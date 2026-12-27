// What Chat knows of the logs Claude Code, Codex, Antigravity CLI and Grok Build keep: the kinds of entry
// it reads and which of their fields, the kinds it passes over on purpose, where the files are and how
// they're named. Data only: compare.mjs holds a new version's logs against it, and the cli-versions suite
// fails when it and the readers (server/transcripts.js, codexcode.js, otherlogs.js, whosechat.js,
// agychat.js, edits.js) no longer say the same. So a reader that starts or stops reading something
// changes this file with it.
//
//   reads    kind -> { needs, may, lists }. needs: on every entry of that kind, or Chat misses it. may:
//            read when it's there. Each field with the types Chat can take: text, number, yesno, list,
//            group ({ … }), none (null). A path: message.content; [] each of a list; * each of a
//            group whose names are somebody's own (file paths).
//   lists    a list of blocks inside an entry: { at, types: { block's type: { needs, may } }, passes }.
//            as: what each is, for a list whose blocks don't say (Antigravity CLI's tool calls).
//   every    fields looked at on any entry, whatever its kind.
//   passes   kinds known, and not read for Chat. A kind in neither is new.
//   skips    fields known, and not read. One that's in none of these is new.
//   where    the files Chat reads. named: how the CLI names those. also: files that hold words of a
//            conversation too, and aren't read for it. * is any name, ** any place under it, <id> a
//            conversation's, <time> a date or time.
//   instead  a log read only where another isn't beside it: { its name: the other's }.
//   shows    what Chat says of what happened in its terminal: the model switched, a /compact.
//   finds    how Chat finds its conversation: 'sent', by what was sent to it (whosechat.js);
//            'starts', by when and with what it was started, and after a /clear by what was sent
//            (otherlogs.js discover, agychat.js); or 'named', by the id Bridge AI gave it, and after a
//            /new by when that was (runtime/builtin.js, otherlogs.js discover).
//   carriesOn  what says, in a log, which one it carries on (null: nothing does).
//   upTo     the version the readers were last changed for.
//
// From this code, its notes and its tests; the blocks and the message around them from Anthropic's
// Messages API; Codex's names from openai/codex (codex-rs/protocol/src/protocol.rs and items.rs,
// codex-rs/rollout/src/policy.rs, December 2026); Antigravity CLI's from its docs (hooks) and what
// 1.6.4 wrote here, 27 December 2026; Grok Build's from its user guide (17-sessions), its source
// (github.com/xai-org/grok-build, xai-grok-shell/src/session/storage) and what 1.0.116 wrote here,
// the same day. Claude Code's and Antigravity CLI's own formats aren't
// published, and only what's been met here is listed: whatever else they write shows as new the first
// time it's checked, and is added here once somebody has looked at it.

const ANY = 'text number yesno list group none'
// What a step was given, whichever tool it used: what otherlogs.js looks for in any CLI's.
const GIVEN = ['toolSummary', 'CommandLine', 'Description', 'Path', 'AbsolutePath', 'TargetFile', 'ScriptPath', 'Role', 'command', 'description', 'file_path', 'filePath', 'path', 'Query', 'Pattern', 'pattern', 'query', 'Url', 'url', 'dir_path', 'DirectoryPath', 'SearchPath']
// A step of Grok Build's, begun or gone on with.
const STEP = {
  may: { timestamp: 'number', 'params.update.title': 'text', 'params.update.kind': 'text', 'params.update.status': 'text', 'params.update.content': 'list', 'params.update.locations': 'list', 'params.update.locations[].path': 'text', 'params.update.rawInput': ANY, ...Object.fromEntries(GIVEN.map((x) => [`params.update.rawInput.${x}`, ANY])) },
  skips: ['params.update.rawOutput'],
  lists: { at: 'params.update.content', types: { diff: { needs: { path: 'text', newText: 'text' }, may: { oldText: 'text none' }, skips: ['_meta'] } }, passes: ['content', 'terminal'] },
}

export const KNOWN = {
  claude: {
    name: 'Claude Code',
    upTo: '2.1.354',
    folder: '.claude',
    finds: 'sent',
    shows: ['model', 'compact'],
    where: ['projects/*/*.jsonl'],
    named: ['projects/*/<id>.jsonl'],
    also: ['projects/*/<id>/**', 'projects/*/memory/**', 'history.jsonl', 'sessions/*', 'session-env/**', 'todos/**', 'file-history/**'],
    // A conversation goes on in the same file when it's resumed, and in one of its own after a /clear.
    // One moved to another file says which it carries on (derived-from), and has all of it.
    carriesOn: 'derived-from',
    // Which session each of its processes is in (whosechat.js readRecords).
    record: { where: 'sessions/*.json', needs: { pid: 'number', sessionId: 'text' } },
    every: {
      type: 'text', uuid: 'text', parentUuid: 'text none', timestamp: 'text', isSidechain: 'yesno', isMeta: 'yesno', isCompactSummary: 'yesno', logicalParentUuid: 'text none', content: ANY, message: 'group', attachment: 'group', 'attachment.type': 'text',
      'message.content': 'text list', 'message.model': 'text', compactMetadata: 'group', error: ANY, isApiErrorMessage: 'yesno',
    },
    reads: {
      user: {
        needs: { uuid: 'text', parentUuid: 'text none', timestamp: 'text', 'message.content': 'text list' },
        may: { isSidechain: 'yesno', isMeta: 'yesno', isCompactSummary: 'yesno', toolUseResult: ANY, 'toolUseResult.structuredPatch': 'list none', 'toolUseResult.structuredPatch[].oldStart': 'number', 'toolUseResult.structuredPatch[].oldLines': 'number', 'toolUseResult.structuredPatch[].newStart': 'number', 'toolUseResult.structuredPatch[].newLines': 'number', 'toolUseResult.structuredPatch[].lines': 'list', 'toolUseResult.originalFile': 'text none', 'toolUseResult.filePath': 'text' },
        skips: ['message.role', 'toolUseResult.*', 'promptId', 'permissionMode', 'origin', 'promptSource', 'turnOrigin', 'turnPromptId', 'turnPosition', 'sandboxed', 'sourceToolAssistantUUID', 'toolResultScreened', 'permissionDecision', 'rowSource', 'isVisibleInTranscriptOnly'],
        lists: {
          at: 'message.content',
          types: {
            text: { needs: { text: 'text' } },
            image: { needs: { source: 'group' }, may: { 'source.type': 'text', 'source.media_type': 'text', 'source.data': 'text' } },
            tool_result: { needs: { tool_use_id: 'text' }, may: { is_error: 'yesno none' }, skips: ['content'] },
          },
          passes: ['document'],
        },
      },
      assistant: {
        needs: { uuid: 'text', parentUuid: 'text none', timestamp: 'text', 'message.content': 'text list', 'message.model': 'text' },
        may: { isSidechain: 'yesno', error: ANY, isApiErrorMessage: 'yesno' },
        skips: ['message.id', 'message.type', 'message.role', 'message.stop_reason', 'message.stop_sequence', 'message.stop_details', 'message.usage', 'message.container', 'message.context_management', 'requestId', 'apiErrorStatus', 'costUSD', 'serverClassifierRequest', 'apiBlockIndex', 'requestRef', 'requestedModel', 'promptCacheRequested', 'effort', 'perTurnEffort', 'madeBy', 'toolInputStreamMs'],
        lists: {
          at: 'message.content',
          types: {
            text: { needs: { text: 'text' } },
            // What a step was given, whichever tool it used; then what each tool Chat knows is given.
            tool_use: { needs: { id: 'text', name: 'text', input: 'group' }, skips: ['caller'], may: { 'input.description': ANY, 'input.command': ANY, 'input.file_path': ANY, 'input.pattern': ANY, 'input.url': ANY, 'input.prompt': ANY, 'input.path': ANY, 'input.notebook_path': ANY, 'input.old_string': ANY, 'input.new_string': ANY, 'input.content': ANY, 'input.edits': ANY, 'input.edits[].old_string': 'text', 'input.edits[].new_string': 'text', 'input.edit_mode': ANY, 'input.cell_id': ANY, 'input.new_source': ANY, 'input.todos': ANY, 'input.todos[].content': 'text', 'input.todos[].status': 'text', 'input.subject': ANY, 'input.taskId': ANY, 'input.status': ANY } },
            'tool_use Bash': { needs: { 'input.command': 'text' } },
            'tool_use Edit': { needs: { 'input.file_path': 'text', 'input.old_string': 'text', 'input.new_string': 'text' } },
            'tool_use Write': { needs: { 'input.file_path': 'text', 'input.content': 'text' } },
          },
          passes: ['thinking', 'redacted_thinking'],
        },
      },
      // Anything the terminal said itself: whether a limit carries on by itself, /model's command and answer.
      system: { needs: { timestamp: 'text' }, may: { content: ANY }, skips: ['subtype', 'level', 'durationMs', 'messageCount', 'commandRun'] },
      'system compact_boundary': { needs: { uuid: 'text' }, may: { parentUuid: 'text none', logicalParentUuid: 'text none', content: 'text', compactMetadata: 'group', 'compactMetadata.preservedMessages': 'group none', 'compactMetadata.preservedMessages.allUuids': 'list', 'compactMetadata.preservedMessages.uuids': 'list', 'compactMetadata.preservedSegment': 'group none', 'compactMetadata.preservedSegment.headUuid': 'text' }, skips: ['subtype', 'level', 'compactMetadata.*'] },
      // A message sent while it worked.
      'attachment queued_command': { needs: { uuid: 'text', timestamp: 'text', 'attachment.prompt': 'text list' }, may: { parentUuid: 'text none', isSidechain: 'yesno', 'attachment.commandMode': 'text', 'attachment.origin': 'group none', 'attachment.origin.kind': 'text', 'attachment.prompt[].type': 'text', 'attachment.prompt[].text': 'text' } },
      // The conversations this one carries on.
      'derived-from': { needs: { sessions: 'list', 'sessions[].via': 'text', 'sessions[].id': 'text none' }, skips: ['v', 'sessions[].type'] },
    },
    // (Most of these were first met in 2.1.346, taken through the conversation on 27 Dec 2026.)
    passes: ['api-request', 'api-request-blob', 'api-request-route', 'api-request-shape', 'queue-operation', 'file-history-snapshot', 'file-history-delta', 'mode', 'permission-mode', 'ai-title', 'atis-latch', 'last-prompt', 'cost-state', 'tools-used',
      ...['informational', 'local_command', 'turn_duration'].map((x) => `system ${x}`),
      ...['prompt_snapshot', 'model', 'environment', 'deferred_tools_delta', 'agent_listing_delta', 'skill_listing', 'session_context', 'date', 'remote_session_change', 'auto_mode', 'compact_file_reference'].map((x) => `attachment ${x}`)],
    skips: ['sessionId', 'session_id', 'cwd', 'version', 'gitBranch', 'entrypoint', 'agentId', 'userType', 'slug'],
  },

  codex: {
    name: 'Codex',
    upTo: '0.180.0',
    folder: '.codex',
    finds: 'sent',
    shows: [],
    // The day folders are today's, yesterday's or tomorrow's by this computer's clock. One a week old
    // is packed (.zst). A thread rewound goes on in a file of its own, _<id>.
    where: ['sessions/<time>/<time>/<time>/*<id>.jsonl', 'sessions/<time>/<time>/<time>/*<id>.jsonl.zst'],
    named: ['', '_<id>'].flatMap((on) => ['', '.zst'].map((packed) => `sessions/<time>/<time>/<time>/rollout-<time>-<id>${on}.jsonl${packed}`)),
    also: ['archived_sessions/**', 'history.jsonl', '*.sqlite', '*.sqlite-wal', '*.sqlite-shm', 'memories/**'],
    carriesOn: 'history_base',
    every: {
      type: 'text', timestamp: 'text', payload: 'group', 'payload.type': 'text', 'payload.name': 'text', 'payload.role': 'text', 'payload.message': ANY, 'payload.error': ANY, 'payload.call_id': 'text', 'payload.output': ANY, 'payload.item': 'group',
      'payload.item.type': 'text', 'payload.item.id': 'text', 'payload.item.status': 'text', 'payload.item.delivery': 'text', 'payload.item.questions': 'list none', 'payload.history_base': 'group none', 'payload.model': 'text none', 'payload.num_turns': 'number', 'payload.input': 'text',
    },
    reads: {
      session_meta: { needs: { timestamp: 'text', 'payload.id': 'text', 'payload.timestamp': 'text', 'payload.cwd': 'text' }, may: { 'payload.source': 'text group none', 'payload.source.subagent': ANY, 'payload.source.internal': ANY, 'payload.thread_source': 'text none', 'payload.parent_thread_id': 'text none', 'payload.history_base': 'group none', 'payload.history_base.thread_id': 'text', 'payload.history_base.end_byte_offset': 'number' }, skips: ['payload.session_id', 'payload.originator', 'payload.cli_version', 'payload.base_instructions', 'payload.history_mode', 'payload.model_provider', 'payload.dynamic_tools', 'payload.forked_from_id', 'payload.forked_from_ordinal_exclusive', 'payload.account_scoped', 'payload.creator_user_id', 'payload.creator_account_id', 'payload.attached_thread', 'payload.runtime_workspace_roots', 'payload.agent_nickname', 'payload.agent_role', 'payload.agent_path', 'payload.selected_capability_roots', 'payload.memory_mode', 'payload.subagent_history_start_ordinal', 'payload.multi_agent_version', 'payload.short_environment_ids', 'payload.context_window', 'payload.git'] },
      turn_context: { needs: { 'payload.model': 'text' }, may: { timestamp: 'text', 'payload.effort': 'text none' }, skips: ['payload.*'] },
      'response_item message': {
        needs: { timestamp: 'text', 'payload.role': 'text', 'payload.content': 'list' },
        skips: ['payload.id', 'payload.phase', 'payload.status', 'payload.end_turn', 'payload.metadata', 'payload.internal_chat_message_metadata_passthrough'],
        // Written by Bridge AI's own chat (chatagent.js), which logs in this format: never Codex's.
        own: ['payload.bridge_error', 'payload.model', 'payload.by', 'payload.by.name', 'payload.by.local', 'payload.instead', 'payload.instead.name', 'payload.instead.kind', 'payload.instead.resets', 'payload.auto', 'payload.short', 'payload.tight', 'payload.tight.smaller'],
        lists: { at: 'payload.content', types: { input_text: { needs: { text: 'text' } }, output_text: { needs: { text: 'text' }, skips: ['annotations', 'logprobs'] }, input_image: { may: { text: 'text' }, skips: ['image_url', 'detail', 'file_id'] } }, passes: ['refusal', 'reasoning_text'] },
      },
      'response_item function_call': { needs: { timestamp: 'text', 'payload.name': 'text', 'payload.call_id': 'text', 'payload.arguments': 'text' }, may: { 'payload.input': 'text' }, skips: ['payload.id', 'payload.namespace', 'payload.status', 'payload.internal_chat_message_metadata_passthrough'] },
      'response_item custom_tool_call': { needs: { timestamp: 'text', 'payload.name': 'text', 'payload.call_id': 'text', 'payload.input': 'text' }, skips: ['payload.id', 'payload.namespace', 'payload.status', 'payload.internal_chat_message_metadata_passthrough'] },
      'response_item function_call_output': { needs: { 'payload.call_id': 'text', 'payload.output': 'text list group' }, may: { 'payload.output.success': 'yesno none', 'payload.output.content': 'text none', 'payload.output[].text': 'text' }, skips: ['payload.id', 'payload.name', 'payload.output[].type', 'payload.internal_chat_message_metadata_passthrough'] },
      'response_item custom_tool_call_output': { needs: { 'payload.call_id': 'text', 'payload.output': 'text list group' }, may: { 'payload.output.success': 'yesno none', 'payload.output.content': 'text none', 'payload.output[].text': 'text' }, skips: ['payload.id', 'payload.name', 'payload.output[].type', 'payload.internal_chat_message_metadata_passthrough'] },
      // The steps it took, as it logs them beside the calls (code mode keeps them nowhere else).
      'event_msg item_completed CommandExecution': { needs: { timestamp: 'text', 'payload.item.id': 'text', 'payload.item.command': 'list text' }, may: { 'payload.item.status': 'text' } },
      'event_msg item_completed FileChange': { needs: { timestamp: 'text', 'payload.item.id': 'text', 'payload.item.changes': 'group' }, may: { 'payload.item.status': 'text', 'payload.item.changes.*.type': 'text', 'payload.item.changes.*.content': 'text', 'payload.item.changes.*.unified_diff': 'text', 'payload.item.changes.*.move_path': 'text none' } },
      'event_msg item_completed McpToolCall': { needs: { timestamp: 'text', 'payload.item.id': 'text', 'payload.item.tool': 'text' }, may: { 'payload.item.status': 'text', 'payload.item.server': 'text', 'payload.item.arguments': ANY, 'payload.item.arguments.*': ANY } },
      'event_msg item_completed DynamicToolCall': { needs: { timestamp: 'text', 'payload.item.id': 'text', 'payload.item.tool': 'text' }, may: { 'payload.item.status': 'text', 'payload.item.arguments': ANY, 'payload.item.arguments.*': ANY } },
      'event_msg item_completed WebSearch': { needs: { timestamp: 'text', 'payload.item.id': 'text' }, may: { 'payload.item.query': 'text none', 'payload.item.action': 'group none', 'payload.item.action.query': 'text none', 'payload.item.action.url': 'text none' } },
      'event_msg item_completed ImageView': { needs: { timestamp: 'text', 'payload.item.id': 'text', 'payload.item.path': 'text' } },
      'event_msg item_completed CollabAgentToolCall': { needs: { timestamp: 'text', 'payload.item.id': 'text', 'payload.item.tool': 'text' }, may: { 'payload.item.prompt': 'text none' } },
      // A question it asks as it works, or a note to you: logged only here.
      'event_msg item_completed AgentMessage': { needs: { timestamp: 'text', 'payload.item.id': 'text' }, may: { 'payload.item.delivery': 'text none', 'payload.item.questions': 'list none', 'payload.item.questions[].title': 'text', 'payload.item.questions[].options': 'list', 'payload.item.content': 'list', 'payload.item.content[].text': 'text' }, skips: ['payload.item.phase', 'payload.item.content[].type'] },
      'event_msg task_started': { skips: ['payload.*'] },
      'event_msg task_complete': { needs: { timestamp: 'text' }, may: { 'payload.error': 'group text none', 'payload.error.message': 'text', 'payload.error.codex_error_info': 'text group none' }, skips: ['payload.*'] },
      'event_msg turn_complete': { needs: { timestamp: 'text' }, may: { 'payload.error': 'group text none', 'payload.error.message': 'text', 'payload.error.codex_error_info': 'text group none' }, skips: ['payload.*'] },
      'event_msg turn_aborted': { skips: ['payload.*'] },
      'event_msg error': { needs: { timestamp: 'text', 'payload.message': 'text' }, may: { 'payload.codex_error_info': 'text group none' } },
      'event_msg agent_message': { skips: ['payload.*'] },
      'event_msg user_message': { skips: ['payload.*'] },
      'event_msg thread_rolled_back': { needs: { 'payload.num_turns': 'number' } },
      'event_msg thread_settings_applied': { needs: { timestamp: 'text', 'payload.thread_settings.model': 'text' }, may: { 'payload.thread_settings.reasoning_effort': 'text none', 'payload.thread_settings.service_tier': 'text none' }, skips: ['payload.thread_settings.*'] },
    },
    passes: ['compacted', 'world_state', 'token_usage_record', 'inter_agent_communication', 'inter_agent_communication_metadata', 'retained_context', 'security_risk_score', 'dynamic_tools_updated', 'realtime_item',
      ...['reasoning', 'additional_tools', 'agent_message', 'local_shell_call', 'tool_search_call', 'tool_search_output', 'web_search_call', 'image_generation_call', 'configuration_update', 'compaction', 'context_compaction'].map((x) => `response_item ${x}`),
      ...['token_count', 'thread_goal_updated', 'mcp_tool_call_end', 'agent_reasoning', 'agent_reasoning_raw_content', 'entered_review_mode', 'exited_review_mode', 'patch_apply_end', 'context_compacted', 'web_search_end', 'image_generation_end', 'sub_agent_activity', 'raw_response_completed'].map((x) => `event_msg ${x}`),
      ...['UserMessage', 'FunctionCallOutput', 'HookPrompt', 'Plan', 'Reasoning', 'SubAgentActivity', 'Extension', 'ImageGeneration', 'EnteredReviewMode', 'ExitedReviewMode', 'ContextCompaction'].map((x) => `event_msg item_completed ${x}`)],
    skips: ['ordinal', 'metadata', 'payload.type', 'payload.turn_id', 'payload.thread_id', 'payload.started_at_ms', 'payload.completed_at_ms', 'payload.item.*'],
  },

  agy: {
    name: 'Antigravity CLI',
    upTo: '1.6.4',
    folder: '.gemini/antigravity-cli',
    finds: 'starts',
    // (A switch of the model is in your next message, as a note of its own.)
    shows: ['compact'],
    // One file for a conversation, resumed or summed up, and one of its own after a /clear. The short
    // one beside it has long steps cut, and is read only where there's no whole one.
    where: ['brain/<id>/.system_generated/logs/transcript_full.jsonl', 'brain/<id>/.system_generated/logs/transcript.jsonl'],
    named: ['brain/<id>/.system_generated/logs/transcript_full.jsonl'],
    instead: { 'transcript.jsonl': 'transcript_full.jsonl' },
    // (chunks: both once more, in pieces of 100 KB, however long the conversation: the whole one
    // stays whole. Its own store is SQLite.)
    also: ['brain/<id>/.system_generated/logs/chunks/**', 'brain/<id>/.system_generated/messages/*', 'brain/<id>/.system_generated/steps/**', 'conversations/<id>.db', 'conversations/<id>.db-wal', 'conversations/<id>.db-shm', 'conversation_summaries.db', 'conversation_summaries.db-wal', 'conversation_summaries.db-shm', 'history.jsonl', 'cache/conversation_metadata.json', 'log/*', 'cli.log'],
    carriesOn: null,
    every: { type: 'text', step_index: 'number', source: 'text', created_at: 'text', content: ANY },
    reads: {
      USER_INPUT: { needs: { content: 'text', created_at: 'text', source: 'text' } },
      // What it said, or the steps it takes next: each reply, with the model it's from.
      PLANNER_RESPONSE: {
        needs: { step_index: 'number', created_at: 'text', model: 'text' },
        may: { content: 'text list', tool_calls: 'list none', error: ANY },
        skips: ['thinking', 'input_tokens', 'cache_read_tokens', 'output_tokens', 'response_id'],
        lists: {
          at: 'tool_calls',
          as: 'call',
          types: {
            // What a step was given, whichever tool it used (the names its retired ones had too, and
            // other CLIs' that otherlogs.js reads alike); then what each tool Chat knows is given.
            call: { needs: { name: 'text', args: 'group' }, may: Object.fromEntries([...GIVEN, 'Target', 'Replacement', 'Edits', 'Content', 'content', 'questions', 'Subagents', 'ServerName', 'ToolName', 'todos', 'plan', 'steps', 'Edits[].Target', 'Edits[].Replacement', 'questions[].question', 'Subagents[].Role', 'Subagents[].TypeName', ...['title', 'status', 'content', 'step', 'description'].map((x) => `steps[].${x}`)].map((x) => [`args.${x}`, ANY])) },
            'call run_command': { needs: { 'args.CommandLine': 'text' } },
            'call read_file': { needs: { 'args.Path': 'text' } },
            'call edit_file': { needs: { 'args.Path': 'text' }, may: { 'args.Target': 'text', 'args.Replacement': 'text', 'args.Edits': 'list text' } },
            'call write_file': { needs: { 'args.Path': 'text', 'args.Content': 'text' } },
          },
          passes: [],
        },
      },
      // What came back from a step: whether it worked.
      GENERIC: { needs: { status: 'text' }, skips: ['exit_code', 'error'] },
      // A /compact, and what it summed up.
      CHECKPOINT: { needs: { content: 'text', created_at: 'text' }, skips: ['input_tokens', 'cache_read_tokens', 'output_tokens', 'response_id'] },
    },
    passes: ['SYSTEM_MESSAGE'],
    skips: ['status'],
  },

  grok: {
    name: 'Grok Build',
    upTo: '1.0.116',
    folder: '.grok',
    finds: 'named',
    // (Its log has nothing of either: a switch shows in the model your next message goes to.)
    shows: [],
    // One file for a conversation, resumed or summed up, and one of its own after a /new. The folder's
    // name is the path of the one it runs in, URL-encoded.
    where: ['sessions/*/<id>/updates.jsonl'],
    named: ['sessions/*/<id>/updates.jsonl'],
    also: [...['chat_history.jsonl', 'events.jsonl', 'rewind_points.jsonl', 'prompt_context.json', 'resources_state.json', 'signals.json', 'summary.json', 'usage.json', 'system_prompt.txt', 'tool_definitions.json', 'compaction_requests/*', 'terminal/*'].map((x) => `sessions/*/<id>/${x}`),
      'sessions/*/prompt_history.jsonl', 'sessions/session_search.sqlite', 'sessions/session_search.sqlite-wal', 'sessions/session_search.sqlite-shm', 'logs/*', 'memtrace/*'],
    carriesOn: null,
    // (An older version's lines have no params around them: read, and not held against this.)
    every: { params: 'group', 'params.update': 'group', 'params.update.sessionUpdate': 'text', 'params.update.content': ANY, 'params.update.content.type': 'text', timestamp: 'number' },
    reads: {
      // What you said, in one piece or more: which message each is of, and the model it goes to.
      user_message_chunk: { needs: { timestamp: 'number', 'params.update.content.text': 'text', 'params.update._meta.promptIndex': 'number', 'params.update._meta.modelId': 'text' }, may: { 'params.update._meta.hostTurn': 'yesno', 'params._meta': 'group', 'params._meta.promptIndex': 'number', 'params._meta.hostTurn': 'yesno' } },
      agent_message_chunk: { needs: { timestamp: 'number', 'params.update.content.text': 'text' } },
      tool_call: { needs: { timestamp: 'number', 'params.update.toolCallId': 'text', 'params.update.title': 'text' }, ...STEP },
      tool_call_update: { needs: { 'params.update.toolCallId': 'text' }, ...STEP },
      plan: { needs: { timestamp: 'number', 'params.update.entries': 'list' }, may: { 'params.update.entries[].content': 'text', 'params.update.entries[].status': 'text' } },
      // The conversation taken back to before one of your messages.
      rewind_marker: { needs: { 'params.update.target_prompt_index': 'number' }, skips: ['params.update.*'] },
    },
    // (The first two met in 1.0.116; the others in its source.)
    passes: ['turn_completed', 'background_tasks', 'agent_thought_chunk', 'available_commands_update', 'diff_review', 'git_branch_update', 'hook_annotation', 'memory_flush_started', 'subagent_spawned', 'subagent_finished'],
    skips: ['method', 'timestamp_us', 'params.sessionId', 'params._meta', 'params.update._meta'],
  },
}
