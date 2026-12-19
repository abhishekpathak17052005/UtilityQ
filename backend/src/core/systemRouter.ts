import { z } from "zod";
import { requireMongoDb } from "../mongo";
import { publicProcedure, router } from "./trpc";

export const systemRouter = router({
  health: publicProcedure
    .input(
      z.object({
        timestamp: z.number().min(0, "timestamp cannot be negative"),
      })
    )
    .query(() => ({
      ok: true,
    })),
  subscribeUpdates: publicProcedure
    .input(
      z.object({
        email: z.string().trim().email("Please enter a valid email address."),
      })
    )
    .mutation(async ({ input }) => {
      const db = await requireMongoDb();
      const email = input.email.trim().toLowerCase();
      const now = new Date();
      await db.collection("newsletterSubscriptions").updateOne(
        { email },
        {
          $set: { email, updatedAt: now },
          $setOnInsert: { createdAt: now },
        },
        { upsert: true }
      );
      return { subscribed: true, email };
    }),
});
