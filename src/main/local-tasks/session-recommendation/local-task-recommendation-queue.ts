import type { LocalTaskRecommendationRequest } from './local-task-recommendation-service'

const MAX_WAITING = 20

type Job = { request: LocalTaskRecommendationRequest; manual: boolean }

/**
 * One library's analyses, one at a time: a person waiting on a card goes before automatic ones,
 * and a queue past 20 gives up its oldest automatic request. A newer request for the same row
 * replaces the waiting one and stops the running one.
 */
export class LocalTaskRecommendationQueue {
  private waiting: Job[] = []
  private running: { id: string; controller: AbortController } | null = null
  private disposed = false

  constructor(
    private readonly run: (
      request: LocalTaskRecommendationRequest,
      signal: AbortSignal
    ) => Promise<void>,
    private readonly dropped: (request: LocalTaskRecommendationRequest) => void
  ) {}

  enqueue(request: LocalTaskRecommendationRequest, manual: boolean): void {
    if (this.disposed) {
      return
    }
    this.cancel(request.id)
    const job = { request, manual }
    if (manual) {
      const firstAuto = this.waiting.findIndex((waiting) => !waiting.manual)
      this.waiting.splice(firstAuto === -1 ? this.waiting.length : firstAuto, 0, job)
    } else {
      this.waiting.push(job)
    }
    while (this.waiting.length > MAX_WAITING) {
      const oldestAuto = this.waiting.findIndex((waiting) => !waiting.manual)
      if (oldestAuto === -1) {
        break
      }
      const [gone] = this.waiting.splice(oldestAuto, 1)
      console.info('[local-tasks:recommend]', gone.request.id, 'queue full, dropped', {
        waiting: this.waiting.length
      })
      this.dropped(gone.request)
    }
    this.pump()
  }

  cancel(id: string): void {
    this.waiting = this.waiting.filter((job) => job.request.id !== id)
    if (this.running?.id === id) {
      this.running.controller.abort()
    }
  }

  dispose(): void {
    this.disposed = true
    this.waiting = []
    this.running?.controller.abort()
  }

  private pump(): void {
    const job = this.running || this.disposed ? undefined : this.waiting.shift()
    if (!job) {
      return
    }
    const running = { id: job.request.id, controller: new AbortController() }
    this.running = running
    void this.run(job.request, running.controller.signal)
      .catch((error: unknown) => {
        console.error('[local-tasks:recommend]', job.request.id, 'analysis threw', error)
      })
      .finally(() => {
        if (this.running === running) {
          this.running = null
        }
        this.pump()
      })
  }
}
