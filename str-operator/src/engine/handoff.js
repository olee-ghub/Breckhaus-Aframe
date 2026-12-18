// Pure handoff builder for Phase 1: approved Action Draft → owning-bot handoff.
// Never auto-executes. Plain JSON in/out. Zero DB, HTTP, or Node dependencies.
import { createActionDraft, isValidActionDraft } from "./actions.js";

export function buildHandoffDocument(actionDraft, {
  writtenAt = new Date().toISOString(),
  decidedBy = null,
  note = null,
} = {}) {
  const draft = createActionDraft({
    ...actionDraft,
    status: "handoff_written",
    decided_by: decidedBy ?? actionDraft?.decided_by ?? null,
    decided_at: actionDraft?.decided_at ?? writtenAt,
  });

  return {
    schema: "breckhaus.action_handoff.v1",
    written_at: writtenAt,
    auto_execute: false,
    send_allowed: false,
    price_changes_allowed: false,
    external_rate_writes_allowed: false,
    human_authorization_required: true,
    requires_owner_yes: true,
    owning_bot: draft.owner_bot,
    domain: draft.domain,
    decided_by: draft.decided_by,
    note: note ?? null,
    action_draft: draft,
    payload: {
      ...draft.handoff_payload,
      title: draft.title,
      rationale: draft.rationale,
      proposed_action: draft.proposed_action,
      target_date: draft.target_date,
      severity: draft.severity,
      property_id: draft.property_id,
    },
  };
}

/**
 * Promote an approved decision into a handoff_written Action Draft + document.
 * Dismissals stay dismissed and do not produce a handoff.
 */
export function promoteDecisionToHandoff(actionDraft, {
  status,
  decidedBy = null,
  note = null,
  writtenAt = new Date().toISOString(),
} = {}) {
  if (status === "dismissed") {
    const draft = createActionDraft({
      ...actionDraft,
      status: "dismissed",
      decided_by: decidedBy ?? actionDraft?.decided_by ?? "oliver",
      decided_at: writtenAt,
    });
    return {
      action_draft: draft,
      handoff: null,
      status: "dismissed",
    };
  }

  if (status !== "approved" && status !== "handoff_written") {
    return {
      action_draft: actionDraft,
      handoff: null,
      status: actionDraft?.status ?? "pending",
    };
  }

  const handoff = buildHandoffDocument(actionDraft, {
    writtenAt,
    decidedBy: decidedBy ?? actionDraft?.decided_by ?? "oliver",
    note,
  });
  return {
    action_draft: handoff.action_draft,
    handoff,
    status: "handoff_written",
  };
}

export function isValidHandoff(doc) {
  if (!doc || typeof doc !== "object") return false;
  return doc.schema === "breckhaus.action_handoff.v1"
    && doc.auto_execute === false
    && doc.send_allowed === false
    && doc.price_changes_allowed === false
    && doc.external_rate_writes_allowed === false
    && doc.human_authorization_required === true
    && doc.requires_owner_yes === true
    && isValidActionDraft(doc.action_draft);
}
