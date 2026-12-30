// Releases started and moved on from GitHub itself, without a terminal (the admin view's Release,
// Promote, Pause and Nightly now only start workflows): rollout.yml and release-start.yml. Each runs
// from main only, with GitHub's own token and only the permissions it needs, and its inputs reach the
// shell as variables, never as code. rollout.yml lets only a version and a number get as far as
// scripts/rollout.js, which refuses the rest; release-start.yml refuses a version that isn't main's,
// runs scripts/release.js, then starts release.yml at the tag (a tag GitHub's token pushes starts
// nothing). Started at a tag, release.yml and test.yml do what a pushed tag makes them do: they go by
// the ref, never by what started them; and Fresh install follows such a run. What goes out before a
// release's tests pass: nothing. A tag starts release.yml alone, whose last job alone can write, and
// the Docker image (docker.yml) goes out once GitHub says the release is published (gh, docker and
// sleep stood in for), latest last. The scripts as the workflows run them (GITHUB_ACTIONS): release.js in a repo of its own with
// an origin on this computer pushes the annotated tag at main and says what starts next, or refuses
// as the run's error (the tag there, main moved on, no CHANGELOG section, the two package.json files
// apart); rollout.js with gh stood in for, its refusals the run's error too. The steps' own shell is
// run by bash (not on Windows, which has none; the rest still runs there).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { checks, ROOT, IS_WIN } from '../lib/harness.mjs'

const { ok, skip, done } = checks('release-controls')
// With \n between lines on Windows too, where git checks them out with \r\n.
const yml = (f) => fs.readFileSync(path.join(ROOT, '.github', 'workflows', f), 'utf8').replace(/\r\n/g, '\n')
const rollout = yml('rollout.yml')
const start = yml('release-start.yml')
const release = yml('release.yml')
const docker = yml('docker.yml')
const fresh = yml('fresh-install.yml')
const test = yml('test.yml')

// A step's shell script as GitHub runs it: its `run: |` block, unindented (or a one-line run).
function script(text, name) {
  const lines = text.split('\n')
  const at = lines.findIndex((l) => l.trim() === `- name: ${name}`)
  if (at < 0) return null
  for (let i = at + 1; i < lines.length && !/^\s*- /.test(lines[i]); i++) {
    const one = /^\s*run: '(.*)'$/.exec(lines[i])
    if (one) return `${one[1].replace(/''/g, '\'')}\n`
    const m = /^(\s*)run: \|$/.exec(lines[i])
    if (!m) continue
    const body = []
    for (let j = i + 1; j < lines.length && (!lines[j].trim() || lines[j].search(/\S/) > m[1].length); j++) body.push(lines[j])
    const cut = Math.min(...body.filter((l) => l.trim()).map((l) => l.search(/\S/)))
    return `${body.map((l) => l.slice(cut)).join('\n').trim()}\n`
  }
  return null
}
// Every place a workflow's inputs are read: only where GitHub puts them in a variable or a title.
const inputsOnlyAsValues = (text) => text.split('\n').filter((l) => l.includes('${{ inputs.')).every((l) => /^\s*(run-name|group|[A-Z_]+): /.test(l))
const jobPermissions = (text) => (/\n    permissions:\n((?: {6}[\w-]+: \w+.*\n)+)/.exec(text)?.[1] || '').trim().split('\n').map((l) => l.trim().replace(/\s*#.*$/, ''))

// ---------- rollout.yml ----------
ok(/^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}version:\n[\s\S]*?required: true[\s\S]*?\n {6}percent:\n[\s\S]*?required: true/m.test(rollout) && !/^\s+(push|schedule|pull_request|workflow_call):/m.test(rollout), 'rollout.yml: started by hand or by the admin view only, with a version and a percentage')
ok(/^run-name: Rollout \$\{\{ inputs\.version \}\} to \$\{\{ inputs\.percent \}\}%$/m.test(rollout), 'its run says which release and to what, so the admin view finds the run and its timeline the change')
ok(/^permissions:\n {2}contents: read\n/m.test(rollout) && JSON.stringify(jobPermissions(rollout)) === '["contents: write"]', 'read-only, but for writing the release\'s notes', jobPermissions(rollout))
ok(inputsOnlyAsValues(rollout) && /run: node scripts\/rollout\.js "\$VERSION" "\$PERCENT"/.test(rollout) && /GH_TOKEN: \$\{\{ github\.token \}\}/.test(rollout) && /GH_REPO: \$\{\{ github\.repository \}\}/.test(rollout), 'the inputs reach the shell as variables, and the repo\'s own script does the change with GitHub\'s token')
ok(/persist-credentials: false/.test(rollout) && /group: rollout-\$\{\{ inputs\.version \}\}/.test(rollout), 'no token kept in the checkout, and one change to a release at a time')

// ---------- release-start.yml ----------
ok(/^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}version:\n[\s\S]*?default: ''/m.test(start) && !/^\s+(push|schedule|pull_request|workflow_call):/m.test(start) && !/required: true/.test(start), 'release-start.yml: started by hand or by the admin view, needing nothing (the version is main\'s)')
ok(/^permissions:\n {2}contents: read\n/m.test(start) && JSON.stringify(jobPermissions(start)) === '["contents: write","actions: write"]', 'read-only, but for the tag and starting the workflows at it', jobPermissions(start))
ok(inputsOnlyAsValues(start) && /^concurrency:\n {2}group: release-start$/m.test(start), 'its input reaches the shell as a variable, and one runs at a time')
const order = ['From main', 'The version asked for is main\'s', 'The checks npm run release makes, then the tag', 'The release, at the tag'].map((n) => start.indexOf(`- name: ${n}`))
ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])), 'in order: from main, the version asked for, the checks and the tag, then the release', order)
const tagging = script(start, 'The checks npm run release makes, then the tag') || ''
ok(/git config user\.name 'github-actions\[bot\]'/.test(tagging) && /^node scripts\/release\.js$/m.test(tagging) && !/--dry-run/.test(tagging) && /echo "tag=v\$\(node -p "require\('\.\/package\.json'\)\.version"\)" >> "\$GITHUB_OUTPUT"/.test(tagging), 'npm run release\'s own script checks and pushes the tag, as the bot', tagging)
const starting = script(start, 'The release, at the tag') || ''
ok(/gh workflow run release\.yml --repo "\$GITHUB_REPOSITORY" --ref "\$TAG"/.test(starting) && (starting.match(/gh workflow run/g) || []).length === 1 && /GH_TOKEN: \$\{\{ github\.token \}\}/.test(start), 'then the release alone, at the tag: what pushing it from a computer starts', starting)
ok(/persist-credentials: true/.test(start) && !/\bnpm (ci|install|i)\b|npx /.test(start), 'the checkout keeps the token for the tag\'s push only where nothing is installed or run but the repo\'s own scripts')

// ---------- a tag started by hand is a pushed tag ----------
ok(/workflow_dispatch:/.test(release) && !/event_name/.test(release), 'release.yml can be started at a tag, and nothing in it asks what started it')
ok(/if: startsWith\(github\.ref, 'refs\/tags\/v'\)\n\s*run: \|\n\s*git fetch --no-tags origin main\n\s*git merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/.test(release) && /\[ "v\$v" = "\$GITHUB_REF_NAME" \]/.test(release), 'started at a tag, the guard checks the tag\'s commit is on main and its version is the tag\'s, as for a push')
ok(/release:\n\s*name: Publish the release\n(\s*# [^\n]*\n)+\s*if: \$\{\{ !cancelled\(\) && \(startsWith\(github\.ref, 'refs\/tags\/v'\) \|\| inputs\.nightly\) && needs\.test\.result == 'success' && needs\.build\.result == 'success' \}\}/.test(release) && /VERSION="\$\{GITHUB_REF_NAME#v\}"/.test(release) && /if: matrix\.platform == 'mac' && \(startsWith\(github\.ref, 'refs\/tags\/v'\) \|\| inputs\.nightly\)/.test(release), 'and publishes it, the Developer ID check first, as for a push')
ok(/elif \[\[ "\$GITHUB_REF" == refs\/tags\/\* \]\]; then base=$/m.test(test) && /if: github\.ref_type != 'tag' && needs\.scope\.outputs\.mobile == 'true'/.test(test), 'its tests are every test, by the ref, and the throwaway Android build left to the release, as for a push')
ok(/github\.event\.workflow_run\.event == 'push' \|\| \(github\.event\.workflow_run\.event == 'workflow_dispatch' && startsWith\(github\.event\.workflow_run\.head_branch, 'v'\)\)/.test(fresh), 'and Fresh install follows a release started at its tag, as it does a pushed one')
// Fresh install by hand: the branch's own Windows build (Build) or a Release run's (its number), never
// both, which would install one and check it against the other's version: refused, saying so, before
// anything is asked of GitHub.
if (!IS_WIN) {
  const which = script(fresh, 'Which release, or which build') || ''
  const x = spawnSync('/bin/bash', ['-e', '-c', which], { env: { PATH: '/usr/bin:/bin', BUILT: 'yes', FROM_RUN: '123', INSTALLER: 'https://example.invalid', GITHUB_OUTPUT: '/dev/null' }, encoding: 'utf8' })
  ok(which && x.status === 1 && /::error::Build and a Release run \(123\) are both set: pick one/.test(x.stdout) && !/gh|jq/.test(x.stderr), 'Fresh install refuses Build and a Release run\'s number together, and says to pick one', { status: x.status, out: x.stdout, err: x.stderr })
}

// ---------- nothing goes out before a release's tests pass ----------
// Every workflow a tag's push starts (tags, or a push of anything), and what each can write to.
const all = fs.readdirSync(path.join(ROOT, '.github', 'workflows')).filter((f) => /\.ya?ml$/.test(f))
const events = (text) => /\non:\n([\s\S]*?)\n(?=\S)/.exec(`${text.replace(/^\s*#.*\n/gm, '')}\nend`)?.[1] || ''
const event = (text, name) => new RegExp(`(?:^|\\n) {2}${name}:([^\\n]*(?:\\n {4}[^\\n]*)*)`).exec(events(text))?.[1]
const byTag = all.filter((f) => { const p = event(yml(f), 'push'); return p != null && (/\btags(-ignore)?:/.test(p) || !/\bbranches:/.test(p)) || event(yml(f), 'create') != null })
ok(byTag.join() === 'release.yml', 'a tag\'s push starts Release and nothing else', byTag)
const last = release.split('\n  release:\n')[1] || ''
const writes = (text) => (text.match(/^\s+[\w-]+: write\b|write-all/gm) || []).length
ok(writes(release) === writes(last) && writes(last) === 3 && !writes(yml('android.yml')) && !writes(test) && !/^ {2}\w/m.test(last) && [release, yml('android.yml')].every((x) => /^permissions:\n {2}contents: read\n/m.test(x)) && !/--publish (?!never)/.test(release), 'and of its jobs only the last, which waits for the tests, can write: what the builds make stays with the run', [writes(release), writes(last)])
const out = docker.split('\n  out:\n')[1]?.split('\n  image:\n')[0] || '', image = docker.split('\n  image:\n')[1] || ''
ok(event(docker, 'push') == null && /^\n {4}workflows: \[Release\]\n {4}types: \[completed\]$/.test(event(docker, 'workflow_run') || '') && /^name: Release$/m.test(release) && event(docker, 'pull_request') != null && event(docker, 'workflow_dispatch') != null, 'the Docker image: started by a Release run\'s end, each time it ends, and never by the tag', events(docker))
ok(/\n {4}if: github\.event_name != 'workflow_run' \|\| startsWith\(github\.event\.workflow_run\.head_branch, 'v'\)\n/.test(out) && /\n {4}needs: out\n {4}if: needs\.out\.outputs\.build == 'true'\n/.test(image) && /\n {6}VERSION: \$\{\{ needs\.out\.outputs\.version \}\}/.test(image) && (docker.match(/VERSION: /g) || []).length === 1, 'built once its first job says so, and of the version that says')
ok(writes(docker) === 1 && /\n {6}packages: write\n/.test(image) && /uses: docker\/login-action[^\n]*\n\s*if: env\.VERSION != ''\n/.test(image) && (docker.match(/^\s*push: .*$/gm) || []).map((x) => x.trim()).join() === "push: ${{ env.VERSION != '' }}" && /tags: type=semver,pattern=\{\{version\}\},value=\$\{\{ env\.VERSION \}\},enable=\$\{\{ env\.VERSION != '' \}\}\n/.test(image) && /flavor: latest=false\n/.test(image), 'pushed only with a version, a pull request\'s never, and only as that version')
ok(/ref: \$\{\{ github\.event\.workflow_run\.head_sha \}\}/.test(image) && /image\.revision=\$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}/.test(image) && /TAG: \$\{\{ github\.event\.workflow_run\.head_branch \|\| \(github\.ref_type == 'tag' && github\.ref_name\) \|\| '' \}\}\n\s*SHA: \$\{\{ github\.event\.workflow_run\.head_sha \|\| github\.sha \}\}\n\s*ENDED: \$\{\{ github\.event\.workflow_run\.conclusion \}\}/.test(out), 'of the release\'s own commit, not main\'s')
const moving = 'latest and <major>.<minor>, to the newest release'
const inOrder = ['Its own tag and no other', 'Build and push (amd64 and arm64)', moving].map((n) => image.indexOf(`- name: ${n}\n`))
ok(inOrder.every((x, i) => x > 0 && (i === 0 || x > inOrder[i - 1])) && /- name: latest and [^\n]*\n\s*if: env\.VERSION != '' && !contains\(env\.VERSION, '-'\)\n/.test(image) && (docker.replace(/^\s*#.*$/gm, '').match(/:latest\b/g) || []).length === 1, 'latest moves in the last step alone, once the version is out, and never for a beta', inOrder)

if (IS_WIN) skip('the Docker image\'s shell steps', 'Windows has no bash')
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-image-'))
  const bin = path.join(dir, 'bin')
  fs.mkdirSync(bin)
  // GitHub, as it answers: a draft or no release is a 404, with its answer on stdout as gh prints it.
  // late: not there for that many questions; down: GitHub's own trouble for that many; bad: with one.
  fs.writeFileSync(path.join(dir, 'gh.cjs'), `const fs = require('fs')
const s = JSON.parse(process.env.GH_SAYS), at = process.argv[3].replace('repos/acme/app/', '')
const log = process.env.LOG, asked = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\\n').filter((l) => l.startsWith('gh')).length : 0
fs.appendFileSync(log, 'gh ' + at + '\\n')
const no = (code) => { console.log('{"message":"no"}'); console.error('gh: no (HTTP ' + code + ')'); process.exit(1) }
if (asked < (s.down || 0) || (s.bad && at.startsWith(s.bad))) no(502)
const tag = at.split('/').pop(), r = s.releases.find((x) => x.tag === tag)
if (at.startsWith('releases/tags/')) { if (!r || r.draft || asked < (s.late || 0)) no(404); console.log(tag) }
else if (at.startsWith('commits/refs/tags/')) { if (!r) no(422); console.log(r.at) }
else if (at === 'releases/latest') console.log(s.latest)
else if (at.startsWith('releases?')) console.log(s.releases.filter((x) => !x.draft && !x.tag.includes('-')).map((x) => x.tag).join('\\n'))
else no(404)
`)
  for (const [name, body] of [['gh', `exec "${process.execPath}" "${path.join(dir, 'gh.cjs')}" "$@"`], ['docker', 'echo "docker $*" >> "$LOG"'], ['sleep', 'echo "sleep $*" >> "$LOG"']]) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
  const step = (name, says, env) => {
    const f = Object.fromEntries(['LOG', 'GITHUB_OUTPUT', 'GITHUB_STEP_SUMMARY'].map((k) => [k, path.join(dir, k)]))
    for (const x of Object.values(f)) fs.rmSync(x, { force: true })
    const x = spawnSync('/bin/bash', ['-e', '-c', script(docker, name) || 'exit 9'], { cwd: dir, env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'acme/app', RUNNER_TEMP: dir, GH_SAYS: JSON.stringify({ releases: [], ...says }), ...f, ...env }, encoding: 'utf8' })
    const read = (k) => (fs.existsSync(f[k]) ? fs.readFileSync(f[k], 'utf8') : '')
    return { status: x.status, said: `${x.stdout}${x.stderr}`, gives: read('GITHUB_OUTPUT').trim().split('\n').filter(Boolean).join(), summary: read('GITHUB_STEP_SUMMARY'), docker: read('LOG').split('\n').filter((l) => l.startsWith('docker')) }
  }
  const S = 'a'.repeat(40), T = 'b'.repeat(40)
  const which = (says, env) => step('The release this image is of', says, { SHA: S, ENDED: 'success', ...env })
  const one = (tag, o = {}) => ({ releases: [{ tag, at: S, ...o }] })
  let r = which(one('v3.31.2'), { TAG: 'v3.31.2' })
  ok(r.status === 0 && r.gives === 'build=true,version=3.31.2', 'a release that\'s published: its image goes out', r)
  r = which(one('v3.30.0-beta.4'), { TAG: 'v3.30.0-beta.4', ENDED: 'failure' })
  ok(r.status === 0 && r.gives === 'build=true,version=3.30.0-beta.4', 'published, though its run ended as a failure (its Android app didn\'t build): it goes out too', r)
  const none = [['failure', {}], ['cancelled', {}], ['', {}], ['failure', one('v3.31.0', { draft: true })]].map(([ENDED, says]) => which(says, { TAG: 'v3.31.0', ENDED }))
  ok(none.every((x) => x.status === 0 && x.gives === '' && /v3\.31\.0 isn't released.*latest stays where it is/.test(x.summary)), 'a release whose tests failed, that was called off, or that\'s still a draft: no image, and it says so', none)
  r = which(one('v3.31.0'), { TAG: 'v3.31.0' })
  ok(r.gives === 'build=true,version=3.31.0', 'its failed jobs run again and it\'s out: then the image is')
  r = which(one('v3.32.0', { at: T }), { TAG: 'v3.32.0', ENDED: 'failure' })
  ok(r.status === 0 && r.gives === '' && /an earlier try at it/.test(r.summary), 'a failed release tagged again on another commit: none of the first', r)
  const slow = [which({ ...one('v3.31.2'), late: 1 }, { TAG: 'v3.31.2' }), which({ ...one('v3.31.2'), down: 2 }, { TAG: 'v3.31.2', ENDED: 'failure' })]
  ok(slow.every((x) => x.status === 0 && x.gives === 'build=true,version=3.31.2'), 'GitHub slow to say so, or not answering at first: asked again', slow)
  const lost = [which({}, { TAG: 'v3.31.2' }), which({ down: 9 }, { TAG: 'v3.31.2', ENDED: 'failure' }), which({ releases: [] }, { TAG: 'v3.31.2' })]
  ok(lost.every((x) => x.status === 1 && x.gives === '' && /::error::GitHub didn't say that v3\.31\.2 is released/.test(x.said)), 'and when it never does, the run fails: no image, and not without a word', lost)
  r = which({ down: 9 }, { TAG: '', ENDED: '' })
  ok(r.status === 0 && r.gives === 'build=true' && /pushed nowhere/.test(r.summary), 'a pull request, or a branch by hand: built, with no version, and GitHub isn\'t asked', r)
  const odd = ['v3.31.0-nightly.20261228.151', 'v-try', 'v3.31', 'v3.31.2; echo hi', '3.31.2'].map((TAG) => which(one(TAG), { TAG }))
  ok(odd.every((x) => x.status === 0 && x.gives === '' && /isn't a release's tag/.test(x.summary)), 'a nightly, or a branch whose name starts like a tag: none', odd)

  const only = (VERSION, TAGS) => step('Its own tag and no other', {}, { IMAGE: 'reg/app', VERSION, TAGS }).status
  ok(only('3.31.2', 'reg/app:3.31.2') === 0 && only('', '') === 0 && only('3.31.2', 'reg/app:3.31.2\nreg/app:latest') === 1 && only('3.31.2', '') === 1 && only('', 'reg/app:3.31.2') === 1, 'an image with more than its own tag, or a release\'s with none, stops there')
  const move = (VERSION, latest, tags, more = {}) => step(moving, { latest, releases: tags.map((tag) => ({ tag, at: S })), ...more }, { IMAGE: 'reg/app', VERSION })
  r = move('3.31.2', 'v3.31.2', ['v3.31.2', 'v3.32.0-beta.1', 'v3.31.1', 'v3.29.4'])
  ok(r.status === 0 && r.docker.join() === 'docker buildx imagetools create -t reg/app:3.31 -t reg/app:latest reg/app:3.31.2', 'the newest release: 3.31 and latest are its image', r)
  r = move('3.31.1', 'v3.31.2', ['v3.31.2', 'v3.31.1'])
  ok(r.status === 0 && !r.docker.length && /Moved to it: none/.test(r.summary), 'an older one\'s, ending late or run again, takes neither back', r)
  r = move('3.30.10', 'v3.31.2', ['v3.30.10', 'v3.31.2', 'v3.30.9', 'v3.3.11'])
  ok(r.docker.join() === 'docker buildx imagetools create -t reg/app:3.30 reg/app:3.30.10', 'a patch of an older line: 3.30 moves, latest doesn\'t', r)
  const cut = [{ down: 9 }, { bad: 'releases/latest' }, { bad: 'releases?' }].map((o) => move('3.31.2', 'v3.31.2', ['v3.31.2'], o))
  ok(cut.every((x) => x.status !== 0 && !x.docker.length), 'GitHub not answering: neither moves, and the run fails', cut)
  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------- the steps' own shell ----------
if (IS_WIN) skip('the workflows\' shell steps', 'Windows has no bash')
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-steps-'))
  const bash = (text, env, cwd = dir) => { const x = spawnSync('/bin/bash', ['-e', '-c', text], { cwd, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' }); return { status: x.status, out: `${x.stdout}${x.stderr}` } }
  const check = script(rollout, 'From main, with a version and a percentage')
  const main = { GITHUB_REF: 'refs/heads/main' }
  ok(['3.20.0', 'v3.20.0', '3.21.0-beta.1'].every((v) => bash(check, { ...main, VERSION: v, PERCENT: '50' }).status === 0) && bash(check, { ...main, VERSION: '3.20.0', PERCENT: '150' }).status === 0, 'rollout: a version and a whole number go on (scripts/rollout.js refuses over 100)')
  const refused = [
    [{ GITHUB_REF: 'refs/heads/feature', VERSION: '3.20.0', PERCENT: '50' }, /from main only, not refs\/heads\/feature/],
    [{ ...main, VERSION: '--dry-run', PERCENT: '50' }, /"--dry-run" isn't a version/],
    [{ ...main, VERSION: '3.20.0; echo hi', PERCENT: '50' }, /isn't a version/],
    [{ ...main, VERSION: '3.20.0', PERCENT: '--dry-run' }, /a whole number from 0 to 100, not "--dry-run"/],
    [{ ...main, VERSION: '3.20.0', PERCENT: '' }, /a whole number/],
    [{ ...main, VERSION: '3.20.0', PERCENT: 'ten' }, /a whole number/],
  ].map(([env, said]) => { const r = bash(check, env); return r.status !== 0 && said.test(r.out) && /::error::/.test(r.out) ? null : r })
  ok(refused.every((r) => r === null), 'and refuses, as the run\'s error: off main, something that isn\'t a version, a flag or nothing for the percentage', refused)
  fs.writeFileSync(path.join(dir, 'package.json'), '{ "version": "99.1.0" }\n')
  const asked = script(start, 'The version asked for is main\'s')
  const a = [bash(asked, { ASKED: '' }), bash(asked, { ASKED: '99.1.0' }), bash(asked, { ASKED: '99.0.9' })]
  ok(a[0].status === 0 && a[1].status === 0 && a[2].status !== 0 && /::error::release: main is at 99\.1\.0 now, not 99\.0\.9/.test(a[2].out), 'release start: no version asked for, or main\'s, goes on; another (main moved on since the admin view showed it) is refused', a.map((x) => x.out))
  const from = script(start, 'From main')
  ok(bash(from, main).status === 0 && /from main only, not refs\/tags\/v1\.0\.0/.test(bash(from, { GITHUB_REF: 'refs/tags/v1.0.0' }).out), 'and only from main', from)
  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------- scripts/release.js as release-start.yml runs it ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-release-start-'))
  const repo = path.join(dir, 'repo')
  const other = path.join(dir, 'other')
  const origin = path.join(dir, 'origin.git')
  // (And what the manual's check reads: a release checks it's up to date, scripts/manual.js.)
  for (const f of ['scripts/release.js', 'scripts/check-private.js', 'shared/private.js', 'shared/version.js', 'shared/rollout.js', 'scripts/manual.js', 'shared/manual.md', 'scripts/appmap.mjs', 'shared/appmap.json', 'shared/places.js', 'README.md', 'src/components/Settings.jsx', 'src/components/settings/search.js', 'src/trials.js']) {
    fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true })
    fs.copyFileSync(path.join(ROOT, f), path.join(repo, f))
  }
  fs.mkdirSync(path.join(repo, 'desktop'))
  const gitConfig = path.join(dir, 'gitconfig')
  fs.writeFileSync(gitConfig, '[user]\n\tname = github-actions[bot]\n\temail = bot@example.com\n[init]\n\tdefaultBranch = main\n')
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, BRIDGE_HOME: path.join(dir, 'data'), GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1', GITHUB_ACTIONS: 'true' }
  delete env.GITHUB_REF_NAME
  const git = (cwd, ...a) => spawnSync('git', a, { cwd, env, encoding: 'utf8' })
  spawnSync('git', ['init', '-q', '--bare', origin], { env })
  git(dir, 'init', '-q', repo)
  git(repo, 'remote', 'add', 'origin', origin)
  const version = (v, section, desktop = v) => {
    fs.writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'bridge-ai', version: v, type: 'module' }, null, 2)}\n`)
    fs.writeFileSync(path.join(repo, 'desktop', 'package.json'), `${JSON.stringify({ name: 'bridge-ai-desktop', version: desktop, build: { mac: { minimumSystemVersion: '14.0' } } }, null, 2)}\n`)
    fs.writeFileSync(path.join(repo, 'CHANGELOG.md'), `# Changelog\n\n${section == null ? '' : `## ${v}\n\n${section}\n\n`}## 3.12.0\n\nThe one before.\n`)
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', `Bridge AI ${v}`)
    git(repo, 'push', '-q', 'origin', 'HEAD:main')
  }
  const run = () => { const x = spawnSync(process.execPath, [path.join(repo, 'scripts', 'release.js')], { cwd: repo, env, encoding: 'utf8' }); return { status: x.status, out: `${x.stdout}${x.stderr}` } }
  const tags = () => git(repo, 'ls-remote', '--tags', 'origin').stdout.trim()

  version('99.1.0', 'Everyone gets the new thing.\n\n<!-- rollout: 10 -->')
  let r = run()
  const head = git(repo, 'rev-parse', 'HEAD').stdout.trim()
  ok(r.status === 0 && /10% of computers on Stable are offered it at first/.test(r.out) && new RegExp(`${head}\\s+refs/tags/v99\\.1\\.0\\^\\{\\}`).test(tags()), 'release start: main\'s version checked, who it goes to said, and the tag pushed at main\'s commit', r.out)
  ok(git(origin, 'cat-file', '-t', 'v99.1.0').stdout.trim() === 'tag' && /Bridge AI 99\.1\.0/.test(git(origin, 'cat-file', '-p', 'v99.1.0').stdout), 'an annotated tag, as npm run release makes it')
  ok(/starts nothing by itself: release-start\.yml starts the Release workflow at it next, and the Docker image follows once the release is out/.test(r.out) && !/GitHub is building/.test(r.out), 'and it says the push starts nothing, so the workflow starts the release next, and the image follows', r.out)
  r = run()
  ok(r.status !== 0 && /^::error::release: v99\.1\.0 already exists on GitHub/m.test(r.out), 'run again: the tag is there, refused as the run\'s error', r.out)

  version('99.2.0', null)
  r = run()
  ok(r.status !== 0 && /^::error::release: CHANGELOG\.md has no section "## 99\.2\.0"/m.test(r.out) && !/v99\.2\.0/.test(tags()), 'no CHANGELOG section: refused, nothing pushed', r.out)
  version('99.2.0', 'Something.', '99.1.9')
  r = run()
  ok(r.status !== 0 && /^::error::release: desktop\/package\.json is 99\.1\.9 but package\.json is 99\.2\.0/m.test(r.out), 'the two package.json files apart: refused', r.out)

  // Main moves on after the run checked it out: another commit reaches origin first.
  version('99.3.0', 'The next thing.')
  git(dir, 'clone', '-q', origin, other)
  fs.writeFileSync(path.join(other, 'later.txt'), 'merged meanwhile\n')
  git(other, 'add', '-A')
  git(other, 'commit', '-qm', 'Merged meanwhile')
  git(other, 'push', '-q', 'origin', 'HEAD:main')
  r = run()
  ok(r.status !== 0 && /^::error::release: main moved on to [0-9a-f]{7} after this run started at [0-9a-f]{7}; start it again/m.test(r.out) && !/v99\.3\.0/.test(tags()), 'main moved on meanwhile: refused, nothing pushed', r.out)
  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------- scripts/rollout.js as rollout.yml runs it, with the GitHub CLI stood in for ----------
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-rollout-'))
  const state = path.join(dir, 'releases.json')
  const ghJs = path.join(dir, 'gh.cjs')
  fs.writeFileSync(ghJs, `const fs = require('fs')
const all = JSON.parse(fs.readFileSync(process.env.GH_STATE, 'utf8'))
const [cmd, sub, ...rest] = process.argv.slice(2)
const r = cmd === 'release' && all.find((x) => x.tagName === rest[0])
if (!r) { console.error('release not found'); process.exit(1) }
if (sub === 'view') console.log(JSON.stringify(r))
if (sub === 'edit') { r.body = fs.readFileSync(rest[rest.indexOf('--notes-file') + 1], 'utf8'); fs.writeFileSync(process.env.GH_STATE, JSON.stringify(all)) }
`)
  fs.writeFileSync(state, JSON.stringify([{ tagName: 'v99.1.0', body: 'Notes.\n\n<!-- rollout: 10 -->\n', isPrerelease: false, isDraft: false }, { tagName: 'v99.2.0', body: 'Not yet.\n', isPrerelease: false, isDraft: true }]))
  const env = { ...process.env, BRIDGE_GH: ghJs, GH_STATE: state, GITHUB_ACTIONS: 'true' }
  const set = (...a) => { const x = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'rollout.js'), ...a], { cwd: ROOT, env, encoding: 'utf8' }); return { status: x.status, out: `${x.stdout}${x.stderr}` } }
  const notes = () => JSON.parse(fs.readFileSync(state, 'utf8'))[0].body
  let r = set('99.1.0', '50')
  ok(r.status === 0 && /<!-- rollout: 50 -->/.test(notes()) && /now offered to 50% of computers on Stable/.test(r.out), 'rollout: 50, written on the release\'s notes', r.out)
  const said = [set('99.1.0', '150'), set('99.9.9', '10'), set('99.2.0', '10')]
  ok(said[0].status && /^::error::rollout: the percentage is a whole number from 0 to 100, not "150"/m.test(said[0].out) && said[1].status && /^::error::rollout: release not found/m.test(said[1].out) && said[2].status && /^::error::rollout: v99\.2\.0 is a draft/m.test(said[2].out) && /<!-- rollout: 50 -->/.test(notes()), 'and its refusals (over 100, a release GitHub doesn\'t have, a draft) are the run\'s error, nothing changed', said.map((x) => x.out))
  fs.rmSync(dir, { recursive: true, force: true })
}

// ---------- The pre-push hook, as the Model Catalog Sync's force push meets it ----------
// models-catalog.yml checks out main alone, one commit deep, and force-pushes its branch, whose head
// on GitHub (yesterday's refresh) was never fetched: the hook still checks what's pushed, rather
// than failing on a head it hasn't got (every night from 10 Dec).
if (IS_WIN) skip('the pre-push hook on a shallow clone', 'git runs hooks with sh, which Windows has only in Git Bash')
else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-prepush-'))
  const origin = path.join(dir, 'origin.git')
  const full = path.join(dir, 'full')
  const shallow = path.join(dir, 'shallow')
  const gitConfig = path.join(dir, 'gitconfig')
  fs.writeFileSync(gitConfig, '[user]\n\tname = github-actions[bot]\n\temail = 41898282+github-actions[bot]@users.noreply.github.com\n[init]\n\tdefaultBranch = main\n')
  const env = { ...process.env, HOME: dir, BRIDGE_HOME: path.join(dir, 'data'), GIT_CONFIG_GLOBAL: gitConfig, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (cwd, ...a) => { const x = spawnSync('git', a, { cwd, env, encoding: 'utf8' }); return { status: x.status, out: `${x.stdout}${x.stderr}` } }
  spawnSync('git', ['init', '-q', '--bare', origin], { env })
  git(dir, 'init', '-q', full)
  for (const f of ['.githooks/pre-push', 'scripts/check-private.js', 'shared/private.js']) {
    fs.mkdirSync(path.dirname(path.join(full, f)), { recursive: true })
    fs.copyFileSync(path.join(ROOT, f), path.join(full, f))
  }
  fs.writeFileSync(path.join(full, 'models.json'), '{"day":1}\n')
  git(full, 'add', '-A')
  git(full, 'commit', '-qm', 'The app')
  git(full, 'remote', 'add', 'origin', origin)
  git(full, 'push', '-q', 'origin', 'HEAD:main')
  // Yesterday's refresh, on its branch.
  git(full, 'checkout', '-qb', 'chore/sync-model-catalog')
  fs.writeFileSync(path.join(full, 'models.json'), '{"day":2}\n')
  git(full, 'commit', '-qam', 'Refresh model catalog')
  git(full, 'push', '-q', 'origin', 'chore/sync-model-catalog')
  git(full, 'checkout', '-q', 'main')
  fs.writeFileSync(path.join(full, 'README.md'), 'main moved on\n')
  git(full, 'add', '-A')
  git(full, 'commit', '-qm', 'Main moves on')
  git(full, 'push', '-q', 'origin', 'main')
  // Today's, as the workflow makes it: main alone, one commit deep, the hooks on.
  git(dir, 'clone', '-q', '--depth', '1', '--single-branch', '--branch', 'main', `file://${origin}`, shallow)
  git(shallow, 'config', 'core.hooksPath', '.githooks')
  git(shallow, 'checkout', '-qB', 'chore/sync-model-catalog')
  fs.writeFileSync(path.join(shallow, 'models.json'), '{"day":3}\n')
  git(shallow, 'commit', '-qam', 'Refresh model catalog')
  const pushed = git(shallow, 'push', '--force', 'origin', 'chore/sync-model-catalog')
  const there = git(origin, 'show', 'chore/sync-model-catalog:models.json').out.trim()
  ok(pushed.status === 0 && there === '{"day":3}', 'a shallow clone force-pushes over a branch head it never fetched: the hook checks what it pushes and lets it go', pushed.out)
  // And what it pushes is still checked: a settings file of someone's own is refused.
  fs.writeFileSync(path.join(shallow, 'config.json'), '{"name":"Someone"}\n')
  git(shallow, 'add', 'config.json')
  git(shallow, 'commit', '-qm', 'Refresh model catalog')
  const refused = git(shallow, 'push', '--force', 'origin', 'chore/sync-model-catalog')
  ok(refused.status !== 0 && /config\.json/.test(refused.out) && git(origin, 'show', 'chore/sync-model-catalog:models.json').out.trim() === '{"day":3}' && git(origin, 'show', 'chore/sync-model-catalog:config.json').status !== 0, 'and a commit with something personal in it is still refused, nothing pushed', refused.out)
  // A branch with main merged in: commits another branch of the remote has are published already,
  // so they aren't checked again (a made-up home folder in a test of #529's stopped every branch
  // that merged main, 17 Dec), and a commit of its own with the same line is still refused.
  const flagged = "const work = '/Users/someone/code/dates'\n" // private-ok: a made-up folder, for the hook's test
  git(full, 'checkout', '-qb', 'other', 'main')
  fs.writeFileSync(path.join(full, 'dates.js'), flagged)
  git(full, 'add', 'dates.js')
  git(full, 'commit', '-qm', 'Dates, with a made-up folder')
  git(full, 'push', '-q', 'origin', 'other') // (full has no hooks: on the remote already, as main's commits are)
  git(full, 'config', 'core.hooksPath', '.githooks')
  git(full, 'checkout', '-qb', 'mine', 'main')
  fs.writeFileSync(path.join(full, 'mine.txt'), 'mine\n')
  git(full, 'add', 'mine.txt')
  git(full, 'commit', '-qm', 'Mine')
  const first = git(full, 'push', '-q', '-u', 'origin', 'mine')
  git(full, 'fetch', '-q', 'origin')
  git(full, 'merge', '-q', '--no-edit', 'origin/other')
  const merged = git(full, 'push', 'origin', 'mine')
  ok(first.status === 0 && merged.status === 0 && git(origin, 'show', 'mine:dates.js').status === 0, 'a branch that merged commits another branch of the remote has: pushed, those not checked again', { first: first.out, merged: merged.out })
  fs.writeFileSync(path.join(full, 'more.js'), flagged)
  git(full, 'add', 'more.js')
  git(full, 'commit', '-qm', 'More dates')
  const own = git(full, 'push', 'origin', 'mine')
  ok(own.status !== 0 && /more\.js/.test(own.out) && git(origin, 'show', 'mine:more.js').status !== 0, 'and a commit of its own with the same line is still refused, nothing pushed', own.out)
  // Meeting memory: a project it learned that main on GitHub already names isn't flagged (Bridge AI's
  // own name and the tools it's built with come up in its owner's meetings, and stopped every commit
  // on 19 Dec); a project main doesn't name, and a person main does, still are.
  git(full, 'checkout', '-qB', 'names', 'origin/main')
  fs.writeFileSync(path.join(full, 'tools.md'), 'Built with Widgetron.\n')
  fs.writeFileSync(path.join(full, 'people.md'), 'Ada Quillfeather said so.\n')
  git(full, 'add', '-A')
  git(full, 'commit', '-qm', 'Names')
  git(full, 'push', '-q', 'origin', 'names:main')
  git(full, 'fetch', '-q', 'origin')
  fs.writeFileSync(path.join(full, 'new.md'), 'Zorblax next.\n')
  git(full, 'add', 'new.md')
  fs.mkdirSync(path.join(dir, 'data', 'meetings'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'data', 'meetings', 'memory.json'), JSON.stringify({ terms: [{ term: 'Widgetron', kind: 'project', heard: [] }, { term: 'Ada Quillfeather', kind: 'person', heard: [] }, { term: 'Zorblax', kind: 'project', heard: [] }] }))
  const names = spawnSync(process.execPath, ['scripts/check-private.js'], { cwd: full, env, encoding: 'utf8' })
  const said = `${names.stdout}${names.stderr}`
  ok(names.status !== 0 && /people\.md:1/.test(said) && /new\.md:1/.test(said) && !/tools\.md/.test(said), 'meeting memory: a project main already names passes; a person main names, and a project it doesn\'t, are flagged', said)
  fs.rmSync(dir, { recursive: true, force: true })
}

process.exit(done().fail ? 1 : 0)
