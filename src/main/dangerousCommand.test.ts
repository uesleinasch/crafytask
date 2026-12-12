import { describe, expect, it } from 'vitest'
import { commandGuardOutput, dangerousCommand, startCommandError } from './dangerousCommand'

describe('dangerousCommand', () => {
  it.each([
    ['git push --force', 'git push --force'],
    ['git push -f origin main', 'git push --force'],
    ['git push origin main -f', 'git push --force'],
    ['git push -uf origin main', 'git push --force'],
    ['git push --force-with-lease origin main', 'git push --force-with-lease'],
    ['git push --force-with-lease=main:abc origin main', 'git push --force-with-lease'],
    ['git push origin +main', 'git push +ref'],
    ['git push origin --delete feat', 'git push --delete'],
    ['git push -d origin feat', 'git push --delete'],
    ['git push origin :feat', 'git push --delete'],
    ['git push --mirror backup', 'git push --mirror/--prune'],
    ['git reset --hard', 'git reset --hard'],
    ['git reset --hard HEAD~3', 'git reset --hard'],
    ['git clean -fd', 'git clean'],
    ['git clean -xdf', 'git clean'],
    ['git branch -D feat', 'git branch -D'],
    ['git branch -df feat', 'git branch -D'],
    ['git branch --delete --force feat', 'git branch -D'],
    ['git checkout -- .', 'git checkout -- .'],
    ['git checkout .', 'git checkout -- .'],
    ['git checkout HEAD -- :/', 'git checkout -- .'],
    ['git checkout -f main', 'git checkout --force'],
    ['git restore .', 'git restore .'],
    ['git restore --worktree --staged .', 'git restore .'],
    ['git restore -SW .', 'git restore .'],
    ['git stash drop', 'git stash drop'],
    ['git stash clear', 'git stash clear'],
    ['rm -rf build', 'rm -r'],
    ['rm -fr build', 'rm -r'],
    ['rm -r build', 'rm -r'],
    ['rm -Rf build', 'rm -r'],
    ['rm -vrf build', 'rm -r'],
    ['rm -f -r build', 'rm -r'],
    ['rm --recursive build', 'rm -r']
  ])('%s', (command, label) => {
    expect(dangerousCommand(command)).toBe(label)
  })

  it.each([
    ['cd repo && git push -f', 'git push --force'],
    ['npm test; git reset --hard', 'git reset --hard'],
    ['git status || rm -rf dist', 'rm -r'],
    ['ls | xargs rm -rf', 'rm -r'],
    ['make &\ngit clean -fd', 'git clean'],
    ['(cd x; git stash clear)', 'git stash clear'],
    ['echo $(git reset --hard)', 'git reset --hard'],
    ['echo "$(rm -rf /tmp/x)"', 'rm -r'],
    ['echo `git push -f`', 'git push --force'],
    ['bash -c "git push --force"', 'git push --force'],
    ["sh -lc 'cd x && rm -rf y'", 'rm -r'],
    ['eval "git reset --hard"', 'git reset --hard'],
    ['sudo rm -rf /var/x', 'rm -r'],
    ['sudo -u bob rm -rf x', 'rm -r'],
    ['env GIT_SSH=x git push -f', 'git push --force'],
    ['GIT_TRACE=1 git push -f', 'git push --force'],
    ['timeout 30 git push --force', 'git push --force'],
    ['nice -n 10 rm -rf x', 'rm -r'],
    ['rtk git push --force origin main', 'git push --force'],
    ['/usr/bin/git push -f', 'git push --force'],
    ['\\rm -rf x', 'rm -r'],
    ['git -C ../repo push -f', 'git push --force'],
    ['git -c core.x=y --no-pager reset --hard', 'git reset --hard'],
    ['git --git-dir=.git --work-tree . clean -fd', 'git clean']
  ])('composto ou embrulhado: %s', (command, label) => {
    expect(dangerousCommand(command)).toBe(label)
  })

  it.each([
    'git push',
    'git push -u origin feature/fix',
    'git push origin HEAD:refs/heads/feat',
    'git push --tags',
    'git reset HEAD~1',
    'git reset --soft HEAD~1',
    'git clean -n',
    'git clean -fdn',
    'git clean --dry-run',
    'git branch -d feat',
    'git branch -f feat main',
    'git checkout main',
    'git checkout -b feat',
    'git checkout -- src/app.ts',
    'git restore src/app.ts',
    'git restore --staged .',
    'git stash',
    'git stash pop',
    'rm arquivo.txt',
    'rm -f report.txt',
    'rmdir vazio',
    'echo "git push --force"',
    'git commit -m "fix; rm -rf build"',
    "git log --grep='reset --hard'",
    'npm run clean',
    'command -v git',
    ''
  ])('não é destrutivo: %s', (command) => {
    expect(dangerousCommand(command)).toBeNull()
  })
})

describe('commandGuardOutput', () => {
  it('pede permissão no hook PreToolUse para comando destrutivo', () => {
    const out = JSON.parse(commandGuardOutput('cd x && git push -f'))
    expect(out.hookSpecificOutput).toMatchObject({
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask'
    })
    expect(out.hookSpecificOutput.permissionDecisionReason).toMatch(/git push --force/)
  })

  it('fica mudo para comando comum ou entrada que não é texto', () => {
    expect(commandGuardOutput('git status')).toBe('')
    expect(commandGuardOutput(undefined)).toBe('')
  })
})

describe('startCommandError', () => {
  it('recusa comando destrutivo e manda configurar pela tela', () => {
    expect(startCommandError('git reset --hard && npm run dev')).toMatch(/pela tela/)
    expect(startCommandError('npm run dev')).toBeNull()
  })
})
