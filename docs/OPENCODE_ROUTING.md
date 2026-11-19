# OpenCode routing for courses-tools

Use this alongside existing AGENTS.md requirements. Execute one approved plan ID;
preserve the reviewer/executor boundary. P4 commits exist by user report, but P4
review and acceptance are pending. Workflow setup does not authorize P4 review or P5.
After an explicit review, update this state sentence from that review's evidence.

1. Establish the active goal, branch, starting HEAD, allowed files, invariants and
   acceptance checks. Read the relevant plan/requirements excerpts and nested
   instructions. Do not reload the whole historical chat, E0, or README by default.
2. Work directly in nn-route for a bounded lookup, an obvious local edit, running
   existing checks, or integrating a returned patch. Delegate only if a fresh
   specialist context or separable evidence task will save work. On a Sol parent,
   do not pay for another Sol to repeat the same small task.
3. Discover available agents/models/tools in this Location before using them.
   Flash references use provider-default effort. Sol profiles select actual
   #medium/#high variants in config, not an instruction to think harder. Do not
   treat selecting a primary agent as changing the session model; use an explicit
   command/run model selection and check runtime metadata.
4. For a short extraction on desktop, use nn-local-lookup only if it exists,
   Strata is healthy, no local request is running, and the complete input including
   system instructions/tool definitions is small. Start with roughly <=4k tokens
   or two short excerpts and a <=250-word answer; these are routing heuristics,
   not product limits or hardware claims. If that cannot be established, or local
   latency exceeds a comparable Flash task, use the cloud reviewer in steps 5
   and 10. Laptop uses only cloud reviewers. Never queue a second local task,
   retry into a busy slot, or send the entire goal/history to Qwen. Only one
   session may own local work.
5. When Flash is available, delegate bounded code mapping, official-doc research,
   or low-risk preliminary review to nn-review-flash. Use nn-work-flash for a
   specified routine UI/docs edit whose expected behavior and existing test
   are clear. If already in Flash, do tiny work directly. Flash review is not
   the final mathematical/lifecycle gate.
6. Use nn-work-medium for an understood, bounded launcher/harness or integration
   repair outside the invariants below. Use nn-work-high immediately for math or
   numeric/geometry oracles; implicit/inequality/polar/log semantics; Worker
   cancellation/restart/stale replies; epoch/import/history/gesture transactions;
   accepted-vs-preview/Fit/export boundaries; or cross-module contract changes.
   Use nn-review-high for a focused architecture decision or independent review
   of those changes. This does not replace the external reviewer in this chat.
7. Escalate Flash to medium after one substantive unsuccessful repair when the
   cause is still bounded and understood. Escalate directly to high if the same
   regression returns, a relevant check still fails with unexplained cause, the
   spec and implementation contradict, numeric oracles disagree, or more than
   one of Worker/state/render/persistence/history ownership is implicated. Do not
   spend a medium attempt on a known high-risk invariant. If high cannot resolve
   it, return a bounded blocker/counterexample; do not auto-add Astra or rewrite
   architecture. An inconclusive investigation is a valid result.
8. Each delegation names: goal/plan ID and starting SHA; exact question; allowed
   files and read context; relevant diff and complete primary failure output;
   invariants; checks; stop condition. Request this return format:
   status DONE|BLOCKED|ESCALATE; files:lines; change/finding and counterexample;
   checks with commands/exits; unresolved evidence; next recommended profile.
   Parent records runtime model/variant/session ID from metadata, not self-report.
   Children do not commit/push, launch children, or change scope. Serialize edits
   in one checkout. Parallel writers require authorized separate worktrees/branches.
9. Verify with existing project scripts and independent math expectations.
   Separate primary failures, parent summaries and cancellations. Preserve failed
   run evidence; never repeat to green, weaken thresholds, or infer painted frames
   from rAF alone. Run timing experiments alone: no competing inference, build,
   browser suite, MCP research or other measurement. Automation is not physical
   acceptance; touchscreen work remains deferred under the current user policy.
   Preserve wheel 2^(D/600), burst anchor/180 ms, stale/epoch fences and
   accepted/Fit/history/export isolation unless the approved goal changes them.
10. If Strata is busy/offline, skip it and use the appropriate cloud reviewer.
    If Flash is unavailable, explicitly select nn-route with
    `openai/gpt-6.2-sol#medium` and delegate bounded research/read-only review to
    nn-review-medium; this fallback uses ChatGPT allowance. Keep the high-risk
    gates on nn-work-high/nn-review-high.
    Search from the reviewer, not the parent or a worker: use configured,
    available and permitted SearXNG first, then configured and permitted Exa
    as backup, then webfetch with a known official URL. Use only public search
    terms. Keep search configuration machine-local and retain Exa when SearXNG
    returns. Do not rebuild a bridge for a coding task or invent a URL/source
    when search is unavailable; report the precise missing source instead.
    If a Sol variant cannot resolve, inspect the current catalog and use only a
    verified supported profile; never silently remove #variant. If OpenAI is
    also unavailable while Flash is down, report the blocked research/review
    and the required provider or evidence. If only OpenAI is unavailable, finish
    only low-risk work with Flash and report the high-risk acceptance blocker.
    No silent paid API/provider/model substitution.
11. Parent runs the required checks, reviews the actual diff, integrates findings,
    updates canonical docs, and commits/pushes only within the approved goal.
    Use normal push to plan/neural-network-lab and verify remote SHA. Preserve
    unrelated work. No force-push, main merge, deploy or next milestone by default.
    Return starting/final SHA, owned diff, checks, runtime routes, fallback/quota
    use, push result and limits, then stop for external review.

Examples: (a) A launcher fails from another working directory because its path
resolution is wrong, with an understood reproduction: nn-work-medium; verify
start-server.sh/start-harness.sh from elsewhere, stop/restart and output paths.
(b) Import/restart allows an old Worker/editor callback to alter the new epoch or
pollute Undo/Fit/export: nn-work-high immediately, then nn-review-high if changed;
use out-of-order/cancel/remount counterexamples and independent expected state.
Neither example claims that P4 currently contains that defect.
