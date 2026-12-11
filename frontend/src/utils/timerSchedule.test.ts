import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import { findCurrentTask, findNextTask, findUpcomingTasks } from './timerSchedule.ts'

const table = {
  id: 'day-1',
  type: 'day' as const,
  date: '2026-06-15',
  startTime: '09:00',
  tasks: [
    { id: 'a', title: 'Write', duration: 60 },
    { id: 'b', title: 'Review', duration: 30 },
  ],
}

test('upcoming tasks stop after the requested count', () => {
  const during = new Date('2026-06-15T07:30:00.000Z')
  const longer = {
    ...table,
    tasks: [
      { id: 'a', title: 'Write', duration: 60 },
      { id: 'b', title: 'Review', duration: 30 },
      { id: 'c', title: 'Ship', duration: 15 },
    ],
  }
  const upcoming = findUpcomingTasks([longer], during, 2, 'Europe/Prague')
  assert.deepEqual(upcoming.map((item) => item.task.title), ['Review', 'Ship'])
  assert.equal(findUpcomingTasks([longer], during, 1, 'Europe/Prague')[0]?.task.title, 'Review')
})

test('current and next tasks follow the supplied time zone', () => {
  const during = new Date('2026-06-15T07:30:00.000Z')
  const current = findCurrentTask([table], during, 'Europe/Prague')
  assert.equal(current?.task.title, 'Write')
  assert.equal(findNextTask([table], during, 'Europe/Prague')?.task.title, 'Review')
  const later = new Date('2026-06-15T08:10:00.000Z')
  assert.equal(findCurrentTask([table], later, 'Europe/Prague')?.task.title, 'Review')
  assert.equal(findNextTask([table], later, 'Europe/Prague'), null)
})

test('omitting the zone uses the process local clock', () => {
  const script = `
    import { findCurrentTask } from './timerSchedule.ts'
    const table = ${JSON.stringify(table)}
    const during = new Date('2026-06-15T07:30:00.000Z')
    const current = findCurrentTask([table], during)
    process.stdout.write(current?.task.title || '')
  `
  const child = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script], {
    cwd: path.dirname(new URL(import.meta.url).pathname),
    env: { ...process.env, TZ: 'Europe/Prague' },
    encoding: 'utf8',
  })
  assert.equal(child.status, 0, child.stderr)
  assert.equal(child.stdout, 'Write')
})

test('daylight saving boundaries stay on the civil clock', () => {
  const spring = {
    ...table,
    date: '2026-03-08',
    startTime: '01:30',
    tasks: [{ id: 's', title: 'Spring', duration: 120 }],
  }
  const duringSpring = new Date('2026-03-08T07:00:00.000Z')
  assert.equal(findCurrentTask([spring], duringSpring, 'America/New_York')?.task.title, 'Spring')
  const fall = {
    ...table,
    date: '2026-11-01',
    startTime: '01:30',
    tasks: [{ id: 'f', title: 'Fall', duration: 30 }],
  }
  const duringFall = new Date('2026-11-01T05:45:00.000Z')
  assert.equal(findCurrentTask([fall], duringFall, 'America/New_York')?.task.title, 'Fall')
})
