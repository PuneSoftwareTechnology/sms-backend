import { z } from "zod";

const createAssigneeSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, "Name is required").max(100),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export { createAssigneeSchema };
export default { createAssigneeSchema };
