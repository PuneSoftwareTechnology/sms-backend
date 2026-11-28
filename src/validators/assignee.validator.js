import { z } from "zod";

const createAssigneeSchema = z.object({
  body: z.object({
    userId: z.string().uuid("Choose a staff account"),
  }),
  params: z.object({}).optional(),
  query: z.object({}).optional(),
});

export { createAssigneeSchema };
export default { createAssigneeSchema };
