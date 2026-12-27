import { randomBytes } from 'crypto';
import { once } from 'events';
import { lstatSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { createServer } from 'net';
import { join } from 'path';

export async function readLibrary() {
  const windows = process.platform === 'win32';
  const directory = windows
    ? join(process.env.LOCALAPPDATA, 'Millennium', 'LibraryReader')
    : join(process.env.HOME, '.library-reader');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const id = randomBytes(16).toString('hex');
  const request = join(directory, id);
  if (!windows) {
    const stat = lstatSync(directory);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) {
      throw new Error(`Use a private directory owned by your user at ${directory} (mode 700).`);
    }
    if (Buffer.byteLength(request) >= (process.platform === 'darwin' ? 104 : 108)) {
      throw new Error('The home directory path is too long for the library socket.');
    }
  }
  const server = createServer();
  let socket;
  try {
    server.listen(windows ? `\\\\.\\pipe\\library-reader-${id}` : request);
    await once(server, 'listening');
    if (windows) writeFileSync(request, '', { flag: 'wx' });
    [socket] = await once(server, 'connection', { signal: AbortSignal.timeout(10_000) });
    socket.setTimeout(10_000, () => socket.destroy(new Error('Steam stopped responding.')));
    let data = '';
    for await (const chunk of socket.setEncoding('utf8')) data += chunk;
    return JSON.parse(data);
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Open Steam and enable Library Reader in Millennium Settings > Plugins.');
    }
    throw error;
  } finally {
    socket?.destroy();
    server.close();
    if (windows) rmSync(request, { force: true });
  }
}
