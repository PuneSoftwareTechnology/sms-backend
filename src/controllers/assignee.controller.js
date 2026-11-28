import assigneeService from "../services/assignee.service.js";
import { ok } from "../utils/apiResponse.js";

async function listAssignees(req, res) {
  const rows = await assigneeService.listAssignees();
  return ok(res, rows, "Assignees fetched");
}

async function createAssignee(req, res) {
  const row = await assigneeService.createAssignee(
    req.validated.body,
    req.user?.id,
  );
  return ok(res, row, "Name added", 201);
}

async function deleteAssignee(req, res) {
  const row = await assigneeService.deleteAssignee(req.params.id);
  return ok(res, row, "Name removed");
}

export { listAssignees, createAssignee, deleteAssignee };

export default { listAssignees, createAssignee, deleteAssignee };
