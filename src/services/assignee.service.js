import ApiError from "../utils/apiError.js";
import assigneeRepository from "../repositories/assignee.repository.js";

async function listAssignees() {
  return assigneeRepository.listAssignees();
}

async function createAssignee(payload, createdBy) {
  const name = (payload.name || "").trim().replace(/\s+/g, " ");
  if (!name) {
    throw new ApiError(400, "Name is required");
  }
  if (await assigneeRepository.findByName(name)) {
    throw new ApiError(409, "This name is already in the list");
  }
  return assigneeRepository.createAssignee({ name, createdBy });
}

// Enquiries keep the name as text, so removing it from the list only stops it
// being offered in the dropdown; past enquiries still show who had them.
async function deleteAssignee(id) {
  const deleted = await assigneeRepository.deleteAssignee(id);
  if (!deleted) {
    throw new ApiError(404, "Name not found");
  }
  return deleted;
}

export { listAssignees, createAssignee, deleteAssignee };

export default { listAssignees, createAssignee, deleteAssignee };
