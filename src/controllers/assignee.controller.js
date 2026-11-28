import assigneeService from "../services/assignee.service.js";
import { ok } from "../utils/apiResponse.js";

async function listAssignees(req, res) {
  const rows = await assigneeService.listAssignees();
  return ok(res, rows, "Assignees fetched");
}

async function listCandidates(req, res) {
  const rows = await assigneeService.listCandidates();
  return ok(res, rows, "Staff accounts fetched");
}

async function createAssignee(req, res) {
  const row = await assigneeService.createAssignee(
    req.validated.body,
    req.user?.id,
  );
  return ok(res, row, `${row.name} added`, 201);
}

async function deleteAssignee(req, res) {
  const row = await assigneeService.deleteAssignee(req.params.id);
  return ok(res, row, `${row.name} removed`);
}

export { listAssignees, listCandidates, createAssignee, deleteAssignee };

export default { listAssignees, listCandidates, createAssignee, deleteAssignee };
