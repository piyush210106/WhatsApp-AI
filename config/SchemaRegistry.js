// /config/SchemaRegistry.js
// Defines DB tables and Column-Level Security defaults
//
// 4-TIER SECURITY MODEL (ChatWithGemini.txt Lines 1894-1968):
//   "global"           → Tier 1: Everyone can see the real value
//   "@personal_chats"  → Tier 2 (Broad): Only personal chats see real value
//   "@group_chats"     → Tier 2 (Broad): Only group chats see real value
//   (entity badge)     → Tier 3 (Entity-Bound): Only specific person/group
//   "internal"         → Tier 4: Only admin sees real value
//
// If access is DENIED, SecurityDAC checks for a `_alias` column.
// If an alias exists (e.g. title_alias = "Busy"), the alias is shown.
// If no alias exists, the field is stripped entirely.
//
module.exports = {
  "system_logs": {
    "id": "internal",
    "timestamp": "internal",
    "level": "internal",
    "event_type": "internal",
    "message": "internal",
    "metadata_json": "internal"
  },
  "active_jobs": {
    "id": "internal",
    "chat_id": "internal",
    "plan_json": "internal",
    "current_step": "internal",
    "status": "internal",
    "created_at": "internal"
  },
  "contact_manager": {
    "phone_number": "internal",
    "name": "global",
    "assigned_cohorts": "internal"
  },
  "calendar_events": {
    "id": "internal",
    "time": "global",
    "title": "internal",
    "notes": "internal"
  },
  "user_notes": {
    "id": "internal",
    "topic": "global",
    "content": "internal"
  },
  "reminders": {
    "id": "internal",
    "chat_id": "internal",
    "sender_id": "internal",
    "remind_at": "internal",
    "message": "internal",
    "status": "internal",
    "created_at": "internal"
  }
};
