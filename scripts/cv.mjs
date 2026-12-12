import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('../CV/', import.meta.url))
const [mode, url] = process.argv.slice(2)
const sources = [
  'main.tex', 'main_details.tex', 'employment.tex', 'employment_details.tex',
  'education.tex', 'education_details.tex', 'publications.tex', 'opensource.tex',
  'service.tex', 'misc.tex', 'settings.sty', 'bib.bib', 'latexmkrc',
]
function run(command, args, options = {}) {
  return execFileSync(command, args, { cwd, stdio: 'inherit', ...options })
}
function build() {
  const targets = mode === 'all' ? ['main.tex', 'main_details.tex'] : ['main.tex']
  run('latexmk', ['-lualatex', '-halt-on-error', '-interaction=nonstopmode', ...targets])
  for (const target of targets) {
    const log = readFileSync(cwd + target.replace('.tex', '.log'), 'utf8')
    if (/Empty bibliography|Please .*run Biber|undefined references/i.test(log))
      throw Error('Bibliography incomplete. Check ' + target + ' before publishing.')
  }
  copyFileSync(cwd + 'main.pdf', cwd + '../public/CV.pdf')
  console.log('Updated public/CV.pdf')
}

// Keep the Overleaf history outside the website index. Only the named sources
// are overlaid on the remote tree. Unrelated online files are preserved.
function overleaf() {
  const repo = cwd + '.overleaf.git'
  const state = repo + '/reviewed-head'
  const valid = /^https:\/\/(git@)?git\.overleaf\.com\/[a-f0-9]{24}\/?$/i
  if (url && !valid.test(url)) throw Error('Use the Overleaf Git HTTPS URL without a token.')
  if (!existsSync(repo)) {
    if (mode !== 'preview' || !url) throw Error('First run npm run cv:preview -- <Overleaf Git URL>')
    run('git', ['clone', '--bare', url, repo])
  }
  function git(args, input) {
    return run('git', ['--git-dir', repo, ...args], {
      input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'],
    }).trim()
  }
  const remote = git(['remote', 'get-url', 'origin'])
  if (!valid.test(remote) || (url && remote !== url)) throw Error('Overleaf project URL mismatch.')
  git(['fetch', 'origin', 'master'])
  const base = git(['rev-parse', 'FETCH_HEAD'])
  if (mode === 'sync' && (!existsSync(state) || readFileSync(state, 'utf8') !== base))
    throw Error('Cloud changes detected or review missing. Run npm run cv:preview and reconcile first.')
  git(['read-tree', base])
  for (const name of sources) {
    const blob = git(['hash-object', '-w', '--stdin'], readFileSync(cwd + name, 'utf8').replace(/\r\n/g, '\n'))
    git(['update-index', '--add', '--cacheinfo', '100644,' + blob + ',' + name])
  }
  const tree = git(['write-tree'])
  const diff = git(['diff', '--stat', base, tree])
  console.log(remote, '\n', diff || 'Already in sync.')
  if (mode === 'preview') {
    if (diff) console.log(git(['diff', '--ignore-space-at-eol', base, tree]))
    writeFileSync(state, base)
    console.log('Review the diff before running npm run cv:sync. Local source files will replace their cloud counterparts.')
  } else if (diff) {
    const commit = git(['commit-tree', tree, '-p', base, '-m', 'Update CV from local sources'])
    git(['push', 'origin', commit + ':refs/heads/master'])
    writeFileSync(state, commit)
  }
}

if (mode === 'build' || mode === 'all') build()
else if (mode === 'zip') {
  run('tar.exe', ['-a', '-cf', 'CV-overleaf.zip', ...sources])
} else if (mode === 'preview' || mode === 'sync') overleaf()
else throw Error('Unknown CV command')
