// Stand-in GitHub CLI: reaches no GitHub, but answers as gh does, and logs each call to
// ~/gh-calls.log ({ args, cwd, body }). ~/gh-signed-out there: every call says gh isn't signed in,
// as gh does.
//
// For Bots' changes (bots-changes), pull requests kept in ~/gh-prs.json:
//   gh pr create --draft --title=… --body-file=- --base=… --head=…   prints the new pull request's
//                                       address; one for that branch already: "a pull request for
//                                       branch … already exists: <url>", exit 1
//   gh pr view <branch> --json url -q .url   that branch's pull request's address
//   gh pr merge <branch-or-number>      refused for those: a test checks it's never asked
//
// For Issues (issues-api, issues-ui), a made-up GitHub in ~/gh-github.json, which a test writes:
//   { me, repos: { "<owner>/<name>": { settings: { squashMergeAllowed, ... }, issues: [...],
//     prs: [... with comments, reviews and lineComments (REST's shape)], logs: { <job id>: text } } } }
// and answers, each with --repo <owner>/<name>:
//   gh issue list [--assignee @me] [--state open] [--search words] --json …   (assigned to me)
//   gh issue view <n> --json …
//   gh pr list --state open --json …     gh pr view <n> --json …
//   gh pr merge <n> --squash|--merge|--rebase --match-head-commit <sha> [--delete-branch]
//                                       merged (state MERGED, mergedWith, the branch deleted); a
//                                       commit that isn't its head: refused as gh does; mergeRefuse
//                                       on the pull request: refused with those words
//   gh pr comment <n> --body-file -     a comment from me
//   gh run view --job <id> --log-failed|--log   that job's log (logs), or "not found"
//   gh repo view <owner>/<name> --json …       its settings (merge methods allowed) and id (its id, else R_<name>)
//   gh api repos/<owner>/<name>/pulls/<n>/comments   the comments on its lines
//   gh api repos/<owner>/<name>/collaborators/<login>/permission   { permission } from the repo's
//                                       permissions ({ login: 'write' }), else read
//   gh api user                         { login: me } (~/gh-user-fails there: an error, as when gh can't say)
//   (the permission lookup with ~/gh-perm-fails there: an error)
//   gh auth status --hostname <host>    signed in there when hosts (a list) has it; github.com always
//   gh search prs --review-requested=@me|--author=@me --state=open --json …   open pull requests across
//                                       the repos asking for my review (reviewRequested lists me) or mine
// Each change is written back to ~/gh-github.json.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const args = process.argv.slice(2)
const home = os.homedir()
const file = path.join(home, 'gh-prs.json')
const prs = (() => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return [] } })()
const hubFile = path.join(home, 'gh-github.json')
const hub = (() => { try { return JSON.parse(fs.readFileSync(hubFile, 'utf8')) } catch { return null } })()
const opt = (name) => { const a = args.find((x) => x.startsWith(`--${name}=`)); if (a) return a.slice(name.length + 3); const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null }
let body = ''
const done = (code, out = '', err = '') => {
  fs.appendFileSync(path.join(home, 'gh-calls.log'), `${JSON.stringify({ args, cwd: process.cwd(), body })}\n`)
  if (out) process.stdout.write(`${out}\n`)
  if (err) process.stderr.write(`${err}\n`)
  process.exit(code)
}
// --json a,b,c: only those fields, as gh gives them.
const fields = (o) => { const f = opt('json'); if (!f) return o; const out = {}; for (const k of f.split(',')) if (k in o) out[k] = o[k]; return out }
const save = () => fs.writeFileSync(hubFile, JSON.stringify(hub, null, 2))

function fromHub() {
  // (gh repo view takes the repository as its argument, the rest as --repo.)
  const repoName = args[0] === 'repo' && args[1] === 'view' && args[2] && !args[2].startsWith('-') ? args[2] : opt('repo')
  const repo = repoName && hub.repos?.[repoName]
  const me = hub.me || 'tester'
  if (args[0] === 'api' && args[1] === 'user') return fs.existsSync(path.join(home, 'gh-user-fails')) ? done(1, '', 'HTTP 502: Bad Gateway (https://api.github.com/user)') : done(0, JSON.stringify({ login: me }))
  if (args[0] === 'api' && /\/collaborators\//.test(args[1] || '')) {
    const m = /^repos\/([^/]+\/[^/]+)\/collaborators\/([^/]+)\/permission$/.exec(args[1] || '')
    const r = m && hub.repos?.[m[1]]
    if (!r || fs.existsSync(path.join(home, 'gh-perm-fails'))) return done(1, '', 'gh: Not Found (HTTP 404)')
    return done(0, JSON.stringify({ permission: r.permissions?.[m[2]] || (m[2] === me ? 'admin' : 'read'), user: { login: m[2] } }))
  }
  if (args[0] === 'api') {
    const m = /^repos\/([^/]+\/[^/]+)\/pulls\/(\d+)\/comments/.exec(args[1] || '')
    const r = m && hub.repos?.[m[1]]
    const p = r?.prs?.find((x) => x.number === Number(m[2]))
    return p ? done(0, JSON.stringify(p.lineComments || [])) : done(1, '', 'gh: Not Found (HTTP 404)')
  }
  if (args[0] === 'search' && args[1] === 'prs') {
    const mine = args.includes('--author=@me')
    const out = []
    for (const [name, r] of Object.entries(hub.repos || {})) {
      for (const p of r.prs || []) {
        if ((p.state || 'OPEN') !== 'OPEN') continue
        if (mine ? p.author?.login !== me : !(p.reviewRequested || []).includes(me)) continue
        out.push(fields({ number: p.number, title: p.title, repository: { nameWithOwner: name }, url: p.url || `https://github.com/${name}/pull/${p.number}`, author: p.author || null, updatedAt: p.updatedAt || null, isDraft: !!p.isDraft }))
      }
    }
    return done(0, JSON.stringify(out))
  }
  if (!repo) return null
  if (args[0] === 'repo' && args[1] === 'view') return done(0, JSON.stringify(fields({ id: repo.id || `R_${repoName.split('/')[1]}`, defaultBranchRef: { name: 'main' }, ...repo.settings })))
  if (args[0] === 'issue' && args[1] === 'list') {
    const words = String(opt('search') || '').toLowerCase()
    const list = (repo.issues || []).filter((i) => (opt('state') !== 'open' || i.state === 'OPEN') && (opt('assignee') !== '@me' || (i.assignees || []).some((a) => a.login === me)) && (!words || i.title.toLowerCase().includes(words)))
    return done(0, JSON.stringify(list.map(fields)))
  }
  if (args[0] === 'issue' && args[1] === 'view') {
    const i = (repo.issues || []).find((x) => x.number === Number(args[2]))
    return i ? done(0, JSON.stringify(fields(i))) : done(1, '', `GraphQL: Could not resolve to an issue or pull request with the number of ${args[2]}. (repository.issue)`)
  }
  if (args[0] === 'pr' && args[1] === 'list') return done(0, JSON.stringify((repo.prs || []).filter((p) => opt('state') !== 'open' || p.state === 'OPEN').map(fields)))
  const pr = (repo.prs || []).find((x) => x.number === Number(args[2]))
  if (args[0] === 'pr' && args[1] === 'view') return pr ? done(0, JSON.stringify(fields(pr))) : done(1, '', `GraphQL: Could not resolve to a PullRequest with the number of ${args[2]}. (repository.pullRequest)`)
  if (args[0] === 'pr' && args[1] === 'merge') {
    if (!pr) return done(1, '', 'no pull requests found')
    if (pr.state !== 'OPEN') return done(1, '', `Pull request #${pr.number} (${pr.title}) was already merged`)
    const sha = opt('match-head-commit')
    if (sha && sha !== pr.headRefOid) return done(1, '', `GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)`)
    if (pr.mergeRefuse) return done(1, '', pr.mergeRefuse)
    const how = args.includes('--squash') ? 'squash' : args.includes('--rebase') ? 'rebase' : args.includes('--merge') ? 'merge' : null
    if (!how) return done(1, '', '--merge, --rebase, or --squash required when not running interactively')
    Object.assign(pr, { state: 'MERGED', mergedWith: how, branchDeleted: args.includes('--delete-branch') })
    save()
    return done(0, `✓ ${how === 'squash' ? 'Squashed and merged' : how === 'rebase' ? 'Rebased and merged' : 'Merged'} pull request ${repoName}#${pr.number} (${pr.title})`)
  }
  if (args[0] === 'pr' && args[1] === 'comment') {
    if (!pr) return done(1, '', 'no pull requests found')
    const id = `IC_${Date.now()}`
    pr.comments = [...(pr.comments || []), { id, author: { login: me }, authorAssociation: 'OWNER', body, createdAt: new Date().toISOString(), url: `${pr.url}#issuecomment-${id}` }]
    save()
    return done(0, `${pr.url}#issuecomment-${id}`)
  }
  if (args[0] === 'run' && args[1] === 'view') {
    const log = repo.logs?.[opt('job')]
    return log != null ? done(0, args.includes('--log-failed') ? log : `${log}\nwhole log`) : done(1, '', `HTTP 404: Not Found (job ${opt('job')})`)
  }
  return null
}

const go = () => {
  if (fs.existsSync(path.join(home, 'gh-signed-out'))) return done(4, '', 'To get started with GitHub CLI, please run:  gh auth login')
  if (args[0] === 'auth' && args[1] === 'status') {
    const host = opt('hostname') || 'github.com'
    return host === 'github.com' || (hub?.hosts || []).includes(host) ? done(0, '', `✓ Logged in to ${host}`) : done(1, '', `You are not logged into any accounts on ${host}`)
  }
  if (hub && (opt('repo') || args[0] === 'api' || (args[0] === 'search' && args[1] === 'prs') || (args[0] === 'repo' && args[1] === 'view' && hub.repos?.[args[2]]))) { if (fromHub() !== null) return }
  if (args[0] === 'pr' && args[1] === 'create') {
    const head = opt('head')
    const had = prs.find((p) => p.head === head)
    if (had) return done(1, '', `a pull request for branch "${head}" into branch "${had.base}" already exists:\n${had.url}`)
    const n = 100 + prs.length + 1
    const pr = { number: n, url: `https://github.com/acme/app/pull/${n}`, head, base: opt('base'), title: opt('title'), draft: args.includes('--draft'), body }
    prs.push(pr)
    fs.writeFileSync(file, JSON.stringify(prs, null, 2))
    return done(0, `\nCreating draft pull request for ${head} into ${pr.base} in acme/app\n\n${pr.url}`)
  }
  if (args[0] === 'pr' && args[1] === 'view') {
    // A branch's pull request, from the made-up GitHub (the Changes tab's) or the ones opened here.
    const there = hub && Object.values(hub.repos || {}).flatMap((r) => r.prs || []).find((p) => p.headRefName === args[2])
    if (there) return done(0, args.includes('-q') ? there.url : JSON.stringify(fields(there)))
    const pr = prs.find((p) => p.head === args[2])
    return pr ? done(0, pr.url) : done(1, '', `no pull requests found for branch "${args[2]}"`)
  }
  if (args[0] === 'pr' && args[1] === 'merge') return done(1, '', 'merging is not allowed in this test')
  if (args[0] === 'repo' && args[1] === 'view') return done(0, 'main')
  return done(1, '', `unknown command ${args.join(' ')}`)
}
if (args.includes('--body-file=-') || (args.includes('--body-file') && opt('body-file') === '-')) {
  process.stdin.on('data', (d) => { body += d })
  process.stdin.on('end', go)
} else go()
