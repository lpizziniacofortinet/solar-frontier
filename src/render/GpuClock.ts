/** The part of the timer extension that is used. */
interface Timer { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number }

/** Measures how long the graphics card itself works on a frame, where the browser lets it. */
export class GpuClock {
  /** Milliseconds, smoothed; null until there is an answer. */
  ms: number | null = null;
  readonly card: string;
  private readonly timer: Timer | null;
  private readonly waiting: WebGLQuery[] = [];
  private running = false;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const names = gl.getExtension('WEBGL_debug_renderer_info');
    this.card = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }

  begin(): void {
    if (!this.timer || this.waiting.length > 4) return;
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
    this.waiting.push(q);
    this.running = true;
  }

  end(): void {
    const { gl, timer } = this;
    if (!timer) return;
    if (this.running) { gl.endQuery(timer.TIME_ELAPSED_EXT); this.running = false; }
    // Answers come a few frames later.
    while (this.waiting.length && gl.getQueryParameter(this.waiting[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.waiting.shift()!;
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
        const ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
        this.ms = this.ms === null ? ms : this.ms + (ms - this.ms) * 0.1;
      }
      gl.deleteQuery(q);
    }
  }
}
