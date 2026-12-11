/** Schedule math shared by the overlay timer and the premium display. */

export interface ScheduleTask {
  id: string
  title: string
  duration: number
  notebook?: string
}

export interface ScheduleTable {
  id: string
  type: string
  date?: string
  startTime?: string
  tasks: ScheduleTask[]
}

export interface CurrentTaskInfo {
  task: ScheduleTask
  table: ScheduleTable
  remainingSeconds: number
  taskStart: Date
  taskEnd: Date
}

export interface NextTaskInfo {
  task: ScheduleTask
  table: ScheduleTable
  taskStart: Date
  taskEnd: Date
}

interface Wall {
  y: number
  m: number
  d: number
  h: number
  min: number
}

function wallOf(date: Date, timeZone?: string): Wall {
  if (!timeZone) {
    return {
      y: date.getFullYear(),
      m: date.getMonth() + 1,
      d: date.getDate(),
      h: date.getHours(),
      min: date.getMinutes(),
    }
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(date)
  const num = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0')
  return { y: num('year'), m: num('month'), d: num('day'), h: num('hour'), min: num('minute') }
}

/** Instant when `timeZone` (or the local zone) reads h:min on the civil date of `now` in that zone. */
export function wallTimeOnNow(now: Date, hours: number, minutes: number, timeZone?: string): Date {
  const wall = wallOf(now, timeZone)
  if (!timeZone) {
    const date = new Date(now.getTime())
    date.setHours(hours, minutes, 0, 0)
    return date
  }
  let utc = Date.UTC(wall.y, wall.m - 1, wall.d, hours, minutes, 0, 0)
  for (let i = 0; i < 4; i++) {
    const got = wallOf(new Date(utc), timeZone)
    const desired = Date.UTC(wall.y, wall.m - 1, wall.d, hours, minutes, 0, 0)
    const actual = Date.UTC(got.y, got.m - 1, got.d, got.h, got.min, 0, 0)
    if (desired === actual) break
    utc += desired - actual
  }
  return new Date(utc)
}

function addMinutes(now: Date, time: string, minutes: number, timeZone?: string): Date {
  const [h, m] = time.split(':').map(Number)
  const start = wallTimeOnNow(now, h, m, timeZone)
  if (!timeZone) {
    const date = new Date(start.getTime())
    date.setMinutes(date.getMinutes() + minutes)
    return date
  }
  return new Date(start.getTime() + minutes * 60_000)
}

function clockLabel(date: Date, timeZone?: string): string {
  const wall = wallOf(date, timeZone)
  return `${String(wall.h).padStart(2, '0')}:${String(wall.min).padStart(2, '0')}`
}

export function findCurrentTask(tables: ScheduleTable[], now: Date, timeZone?: string): CurrentTaskInfo | null {
  const todayDate = now.toISOString().split('T')[0]

  for (const table of tables) {
    if (table.type !== 'day' || !table.startTime) continue
    const isToday = !table.date || table.date === todayDate
    if (!isToday || table.tasks.length === 0) continue

    let currentTaskTime = table.startTime
    for (const task of table.tasks) {
      const [startH, startM] = currentTaskTime.split(':').map(Number)
      const taskStart = wallTimeOnNow(now, startH, startM, timeZone)
      const taskEnd = addMinutes(now, currentTaskTime, task.duration, timeZone)
      if (now >= taskStart && now < taskEnd) {
        return {
          task,
          table,
          remainingSeconds: (taskEnd.getTime() - now.getTime()) / 1000,
          taskStart,
          taskEnd,
        }
      }
      currentTaskTime = clockLabel(taskEnd, timeZone)
    }
  }
  return null
}

export function findUpcomingTasks(tables: ScheduleTable[], now: Date, limit: number, timeZone?: string): NextTaskInfo[] {
  const todayDate = now.toISOString().split('T')[0]
  const found: NextTaskInfo[] = []
  if (limit <= 0) return found
  for (const table of tables) {
    if (table.type !== 'day' || !table.startTime) continue
    const isToday = !table.date || table.date === todayDate
    if (!isToday) continue
    let accumulatedMinutes = 0
    for (const task of table.tasks) {
      const taskStart = addMinutes(now, table.startTime, accumulatedMinutes, timeZone)
      const taskEnd = addMinutes(now, table.startTime, accumulatedMinutes + task.duration, timeZone)
      if (taskStart > now) {
        found.push({ task, table, taskStart, taskEnd })
        if (found.length >= limit) return found
      }
      accumulatedMinutes += task.duration
    }
  }
  return found
}

export function findNextTask(tables: ScheduleTable[], now: Date, timeZone?: string): NextTaskInfo | null {
  return findUpcomingTasks(tables, now, 1, timeZone)[0] ?? null
}

export function formatRemaining(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

export function formatClock(date: Date, timeZone?: string): string {
  return clockLabel(date, timeZone)
}
