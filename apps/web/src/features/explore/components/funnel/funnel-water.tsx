import { createEffect, on, onCleanup, onMount } from 'solid-js';
import styles from './funnel-banner.module.css';

/**
 * The light on the Full Funnel band's water: drifting caustics (the bright
 * net the sun draws on a pool floor), one fragment shader on a canvas half the
 * band's size. It draws only while the band is on screen; without WebGL, or
 * with reduced motion, the CSS water underneath stands.
 */
const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 r;
uniform float t;
uniform vec3 hi;
float caustic(vec2 uv, float time){
	vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
	vec2 i = p;
	float c = 1.0;
	for (int n = 0; n < 4; n++) {
		float tt = time * (1.0 - 3.5 / float(n + 2));
		i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
		c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / 0.006), p.y / (cos(i.y + tt) / 0.006)));
	}
	c = 1.17 - pow(c / 4.0, 1.4);
	return pow(abs(c), 6.0);
}
void main(){
	vec2 uv = gl_FragCoord.xy / r.x * 2.4;
	uv += 0.03 * vec2(sin(uv.y * 5.0 + t * 0.6), cos(uv.x * 4.0 + t * 0.5));
	float k = clamp(caustic(uv, t * 0.55), 0.0, 1.0);
	float sheen = 0.5 + 0.5 * sin(uv.x * 3.2 + uv.y * 1.6 + t * 0.35);
	float vig = smoothstep(0.0, 0.55, gl_FragCoord.y / r.y);
	float a = clamp(k * 0.78 + sheen * 0.06, 0.0, 0.8) * (0.55 + 0.45 * vig);
	gl_FragColor = vec4(hi * a, a);
}`;

/** The band's `--fb-ice`, as the shader's light. */
const ICE = [0.62, 0.9, 1] as const;
const SCALE = 0.5;
/** The light drifts slowly: 30 frames a second leave the videos their time. */
const FRAME_MS = 1000 / 30 - 2;
/** A 4K band's canvas stays at about a 1080p half. */
const MAX_PIXELS = 1_000_000;
const FIRST_FRAME_SECONDS = 7.5;

/** The canvas size for a band: half of it, never more than {@link MAX_PIXELS}. */
function waterSize(width: number, height: number) {
  const pixels = width * SCALE * height * SCALE;
  const shrink = pixels > MAX_PIXELS ? Math.sqrt(MAX_PIXELS / pixels) : 1;
  return {
    width: Math.max(2, Math.round(width * SCALE * shrink)),
    height: Math.max(2, Math.round(height * SCALE * shrink)),
  };
}

/** The linked program, or null when the machine cannot run it. */
function waterProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export function FunnelWater(props: { paused: boolean }) {
  let canvas!: HTMLCanvasElement;

  onMount(() => {
    const gl = canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      powerPreference: 'low-power',
    });
    const program = gl && waterProgram(gl);
    if (!gl || !program) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
    const position = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform3f(gl.getUniformLocation(program, 'hi'), ...ICE);
    const size = gl.getUniformLocation(program, 'r');
    const clock = gl.getUniformLocation(program, 't');

    let seconds = FIRST_FRAME_SECONDS;
    let last = 0;
    let frame = 0;
    const draw = () => {
      gl.uniform1f(clock, seconds);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      // A resumed loop goes on from where it stopped, never jumps.
      seconds += Math.min(now - last, 100) / 1000;
      last = now;
      draw();
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const observer = new ResizeObserver(() => {
      const next = waterSize(canvas.clientWidth, canvas.clientHeight);
      canvas.width = next.width;
      canvas.height = next.height;
      gl.viewport(0, 0, next.width, next.height);
      gl.uniform2f(size, next.width, next.height);
      draw();
    });
    observer.observe(canvas);
    createEffect(
      on(
        () => props.paused,
        (paused) => {
          stop();
          if (!paused) frame = requestAnimationFrame(loop);
        }
      )
    );
    onCleanup(() => {
      stop();
      observer.disconnect();
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    });
  });

  return (
    <canvas
      ref={canvas}
      class={styles.canvas}
      aria-hidden="true"
      data-testid="funnel-water"
    />
  );
}
