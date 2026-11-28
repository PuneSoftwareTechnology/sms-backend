import ApiError from "../utils/apiError.js";
import assigneeRepository from "../repositories/assignee.repository.js";

async function listAssignees() {
  return assigneeRepository.listAssignees();
}

async function listCandidates() {
  return assigneeRepository.listCandidates();
}

async function createAssignee({ userId }, createdBy) {
  const user = await assigneeRepository.findStaffUser(userId);
  if (!user) {
    throw new ApiError(404, "Staff account not found");
  }
  if (await assigneeRepository.findByUserId(userId)) {
    throw new ApiError(409, `${user.name} is already in the list`);
  }
  return assigneeRepository.createAssignee({ userId, createdBy });
}

// Removing someone only stops them being offered in the dropdown; enquiries
// already assigned to them keep the assignment.
async function deleteAssignee(id) {
  const deleted = await assigneeRepository.deleteAssignee(id);
  if (!deleted) {
    throw new ApiError(404, "Assignee not found");
  }
  return deleted;
}

export { listAssignees, listCandidates, createAssignee, deleteAssignee };

export default { listAssignees, listCandidates, createAssignee, deleteAssignee };
