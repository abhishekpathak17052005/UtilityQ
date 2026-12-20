import { z } from "zod";

export const currency = z.enum(["USD", "EUR", "GBP", "INR"]);
export const employmentStatus = z.enum(["Active", "On leave", "Inactive"]);
export const clientStatus = z.enum(["Active", "Inactive"]);
export const projectStatus = z.enum(["Active", "On hold", "Closed"]);
export const billingClassification = z.enum(["Billable", "Non-billable"]);
export const timeEntryStatus = z.enum([
  "Draft",
  "Submitted",
  "Approved",
  "Rejected",
]);
export const userRole = z.enum([
  "admin",
  "manager",
  "finance",
  "consultant",
  "user",
]);
export const userStatus = z.enum(["active", "disabled"]);

export const attendanceDateRange = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .refine(({ from, to }) => from <= to, {
    message: "Start date must be on or before end date.",
    path: ["to"],
  });

export const expenseCategory = z.enum([
  "Travel",
  "Meals",
  "Software",
  "Equipment",
  "Lodging",
  "Other",
]);
export const expenseStatus = z.enum([
  "Draft",
  "Submitted",
  "Approved",
  "Rejected",
]);
function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const expenseInput = z.object({
  consultantId: z.string().optional(),
  clientId: z.string().min(1),
  projectId: z.string().min(1),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category: expenseCategory,
  description: z.string().trim().min(1).max(500),
  amount: z.number().positive(),
  currency,
  isBillable: z.boolean().default(true),
  isReimbursable: z.boolean().default(true),
  receiptUrl: z
    .string()
    .trim()
    .url()
    .refine(isSafeHttpUrl, "Receipt URL must use http:// or https://.")
    .optional()
    .nullable(),
});

export const consultantInput = z.object({
  employeeCode: z.string().trim().min(1).max(32),
  firstName: z.string().trim().min(1).max(120),
  lastName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(320),
  role: z.string().trim().min(1).max(160),
  department: z.string().trim().min(1).max(160),
  employmentStatus,
  weeklyCapacityHours: z.coerce.number().positive().max(168),
  billingRate: z.coerce.number().nonnegative(),
  currency,
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const clientInput = z.object({
  clientCode: z.string().trim().min(1).max(32),
  name: z.string().trim().min(1).max(200),
  status: clientStatus,
  defaultCurrency: currency,
});

export const projectInput = z
  .object({
    clientId: z.string().min(1),
    name: z.string().trim().min(1).max(200),
    status: projectStatus,
    billingCurrency: currency,
    budgetCapHours: z.number().min(0).max(100000).nullable().optional(),
    budgetCapAmount: z.number().min(0).max(1000000000).nullable().optional(),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  })
  .refine(
    ({ startDate, endDate }) => !startDate || !endDate || endDate >= startDate,
    {
      message: "Project end date must not be before start date.",
      path: ["endDate"],
    }
  );

export const timeEntryInput = z.object({
  consultantId: z.string().min(1),
  clientId: z.string().min(1),
  projectId: z.string().min(1),
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(1).max(5000),
  hours: z.coerce.number().positive().max(24),
  billingClassification,
  billingRate: z.coerce.number().nonnegative().nullable().optional(),
  currency: currency.nullable().optional(),
});

export const retainerType = z.enum(["HOURS", "AMOUNT"]);
export const billingFrequency = z.enum(["MONTHLY", "QUARTERLY", "ANNUALLY"]);

export const retainerInput = z.object({
  clientId: z.string().min(1),
  projectId: z.string().min(1).nullable().optional(),
  name: z.string().trim().min(1).max(200),
  type: retainerType,
  contractedHours: z.coerce
    .number()
    .positive()
    .max(10000)
    .nullable()
    .optional(),
  contractedAmount: z.coerce
    .number()
    .positive()
    .max(100000000)
    .nullable()
    .optional(),
  currency,
  billingFrequency,
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rolloverAllowed: z.boolean(),
  alertThresholdPercent: z.coerce.number().min(0).max(100),
});

export const invoiceStatus = z.enum([
  "Draft",
  "Sent",
  "Paid",
  "Overdue",
  "Cancelled",
]);

const orderedInvoiceDates = <T extends { issueDate: string; dueDate: string }>(
  schema: z.ZodType<T>
) => schema.refine(value => value.dueDate >= value.issueDate, {
  message: "Due date must be on or after issue date.",
  path: ["dueDate"],
});

export const createInvoiceInput = orderedInvoiceDates(z.object({
  clientId: z.string().min(1),
  projectId: z.string().min(1).nullable().optional(),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  currency,
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(500),
        hours: z.coerce.number().positive().nullable().optional(),
        rate: z.coerce.number().nonnegative().nullable().optional(),
        amount: z.coerce.number().nonnegative(),
        timeEntryIds: z.array(z.string()).optional(),
      })
    )
    .min(1),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  paymentTerms: z.string().trim().max(100).nullable().optional(),
}));

export const generateInvoiceInput = orderedInvoiceDates(z.object({
  clientId: z.string().min(1),
  projectId: z.string().min(1).nullable().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  taxPercent: z.coerce.number().min(0).max(100).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  paymentTerms: z.string().trim().max(100).nullable().optional(),
}));
