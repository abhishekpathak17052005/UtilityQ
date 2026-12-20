import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "./routers";
import { createContext } from "./core/context";
import { checkMongoHealth } from "./mongo";
import { ensureConfiguredSuperadmin } from "./seedSuperadmin";
import {
  getKeepAliveStatus,
  startKeepAliveScheduler,
  stopKeepAliveScheduler,
} from "./keepAlive";
import { sweepAllTrialExpirationNotifications } from "./subscriptionDb";
import { recordErrorLog } from "./telemetryDb";
import {
  createTieredRateLimiter,
  rejectDangerousPayloadKeys,
  securityHeaders,
} from "./securityMiddleware";

const port = Number(process.env.PORT || "5000");
const hostname = "0.0.0.0";

async function start() {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");

  const isProduction = process.env.NODE_ENV === "production";
  if (!process.env.MONGODB_URI) {
    throw new Error(
      "[Startup] Missing required environment variable: MONGODB_URI"
    );
  }
  if (
    isProduction &&
    !process.env.SESSION_SECRET &&
    !process.env.MANUS_JWT_SECRET
  ) {
    throw new Error(
      "[Startup] Production deployment requires SESSION_SECRET for secure session management."
    );
  }

  const app = express();
  const server = createServer(app);

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(securityHeaders(isProduction));

  // CORS middleware with trusted origin restrictions
  const allowedOrigins = process.env.CORS_ALLOWED_ORIGINS
    ? process.env.CORS_ALLOWED_ORIGINS.split(",").map(s => s.trim())
    : [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        process.env.FRONTEND_URL,
      ].filter(Boolean);

  if (isProduction && allowedOrigins.includes("*")) {
    throw new Error(
      "[Startup] CORS_ALLOWED_ORIGINS must list explicit origins in production; wildcard origins cannot be used with credentialed requests."
    );
  }

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      if (!isProduction || allowedOrigins.includes(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Access-Control-Allow-Credentials", "true");
        res.vary("Origin");
      }
    }
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS"
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Origin, X-Requested-With, Content-Type, Accept, Authorization, x-nexcore-org-id, x-nexcore-client"
    );
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Structured logging middleware without secret exposure
  app.use((req, res, next) => {
    const start = Date.now();
    const url = req.path;
    res.on("finish", () => {
      const duration = Date.now() - start;
      const log = {
        timestamp: new Date().toISOString(),
        method: req.method,
        path: url,
        status: res.statusCode,
        durationMs: duration,
      };
      if (
        (url !== "/api/health" && url !== "/api/ping" && url !== "/health") ||
        res.statusCode >= 400
      ) {
        console.log(JSON.stringify(log));
      }
    });
    next();
  });

  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ limit: "2mb", extended: true }));
  app.use(rejectDangerousPayloadKeys);
  app.use(createTieredRateLimiter());

  app.get("/", (_req, res) =>
    res.json({
      status: "ok",
      service: "UtilityQ — Consultant Utilization & Billing API",
      version: "1.0.0",
    })
  );

  const handlePing = (_req: express.Request, res: express.Response) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      status: "ok",
      alive: true,
      service: "UtilityQ ERP API",
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  };
  const buildTimestamp =
    process.env.BUILD_TIMESTAMP || new Date().toISOString();
  const commitSha = (
    process.env.RENDER_GIT_COMMIT ||
    process.env.GIT_COMMIT_SHA ||
    process.env.COMMIT_SHA ||
    "unknown"
  ).trim();
  const shortSha =
    commitSha !== "unknown" ? commitSha.slice(0, 7) : "unknown";

  app.get("/api/version", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({
      service: "UtilityQ ERP API",
      version: "1.0.0",
      commitSha,
      shortSha,
      buildTimestamp,
      environment: process.env.NODE_ENV || "development",
    });
  });

  app.get("/api/ping", handlePing);
  app.get("/health", handlePing);

  app.get("/api/health", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const mongoHealth = await checkMongoHealth();
    const statusCode = mongoHealth.connected ? 200 : 503;

    if (isProduction) {
      res.status(statusCode).json({
        status: mongoHealth.connected ? "ok" : "degraded",
        service: "UtilityQ ERP API",
        version: "1.0.0",
        environment: "production",
        database: {
          engine: "MongoDB",
          connected: mongoHealth.connected,
        },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const uptimeSec = Math.floor(process.uptime());
    const memory = process.memoryUsage();
    const response = {
      status: mongoHealth.connected ? "ok" : "degraded",
      service: "UtilityQ ERP API",
      version: "1.0.0",
      environment: process.env.NODE_ENV || "development",
      uptimeSeconds: uptimeSec,
      timestamp: new Date().toISOString(),
      database: {
        engine: "MongoDB",
        ...mongoHealth,
      },
      keepAlive: getKeepAliveStatus(),
      memory: {
        rssMb: Math.round(memory.rss / (1024 * 1024)),
        heapUsedMb: Math.round(memory.heapUsed / (1024 * 1024)),
      },
    };

    res.status(statusCode).json(response);
  });

  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
      onError({ error, path }) {
        if (error.code === "INTERNAL_SERVER_ERROR") {
          void recordErrorLog({
            source: "backend",
            message: error.message || "Internal server error",
            stack: error.stack ?? null,
            path: path ? `/api/trpc/${path}` : "/api/trpc",
            statusCode: 500,
          });
        }
      },
    })
  );

  server.on("error", error => {
    console.error("Server failed:", error.message);
    process.exit(1);
  });

  const shutdown = () => {
    stopKeepAliveScheduler();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  server.listen(port, hostname, async () => {
    console.log(
      `[UtilityQ] Backend API listening on http://${hostname}:${port} (env: ${process.env.NODE_ENV || "development"})`
    );
    startKeepAliveScheduler();
    const mongoHealth = await checkMongoHealth();
    if (mongoHealth.connected) {
      console.log(
        `[UtilityQ] Database connected: ${mongoHealth.database} (${mongoHealth.topology}, transactions: ${mongoHealth.transactionsSupported ? "supported" : "standalone fallback"})`
      );
      ensureConfiguredSuperadmin().catch(err => {
        console.warn("[UtilityQ] Superadmin startup provisioning failed:", err);
      });
      sweepAllTrialExpirationNotifications().catch(() => undefined);
      setInterval(
        () => {
          sweepAllTrialExpirationNotifications().catch(() => undefined);
        },
        6 * 60 * 60 * 1000
      ).unref();
      if (
        isProduction &&
        !mongoHealth.transactionsSupported &&
        process.env.ALLOW_STANDALONE_IN_PROD !== "true"
      ) {
        console.warn(
          "[UtilityQ] Standalone MongoDB detected in production; multi-document transactions require a replica set."
        );
      }
    } else {
      console.error(
        "[UtilityQ] Database connection failed:",
        mongoHealth.error
      );
    }
  });
}

start().catch(error => {
  console.error(error);
  process.exit(1);
});
