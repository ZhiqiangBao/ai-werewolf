export interface ShutdownPorts {
  stopAccepting(): Promise<void>;
  closeStreams(): void;
  closeRooms(): Promise<{ durable: boolean }>;
  closeSpeech(): Promise<void>;
  closeFrontend(): Promise<void>;
  forceConnections(): void;
  release(): void;
  graceMs: number;
}

/** 退出状态：0 正常，1 保存或释放失败，2 超过宽限。 */
export async function shutdownResources(ports: ShutdownPorts): Promise<0 | 1 | 2> {
  let failed = false;
  const pending = new Set<string>();
  async function track<T>(name: string, close: () => Promise<T>): Promise<T> {
    pending.add(name);
    try { return await close(); }
    finally { pending.delete(name); }
  }

  const serverClosed = track('HTTP 连接', () => ports.stopAccepting());
  try { ports.closeStreams(); } catch { failed = true; }
  const roomsClosed = track('房间保存与释放', () => ports.closeRooms());
  const speechClosed = track('语音资源', () => ports.closeSpeech());
  const frontendClosed = track('开发前端', () => ports.closeFrontend());
  const cleanup = Promise.allSettled([serverClosed, roomsClosed, speechClosed, frontendClosed]).then(
    ([http, rooms, speech, frontend]) => http.status === 'fulfilled' && rooms.status === 'fulfilled'
      && rooms.value.durable && speech.status === 'fulfilled' && frontend.status === 'fulfilled',
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => { timer = setTimeout(() => resolve('timeout'), ports.graceMs); });
  const result = await Promise.race([cleanup, timeout]);
  if (timer) clearTimeout(timer);
  if (result === 'timeout') {
    console.error(`服务退出超时，仍在等待${[...pending].join('、')}。`);
    try { ports.forceConnections(); } catch { failed = true; }
  }
  try { ports.release(); } catch { failed = true; }
  return result === 'timeout' ? 2 : result && !failed ? 0 : 1;
}
