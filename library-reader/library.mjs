import { randomBytes } from 'crypto';
import { once } from 'events';
import { lstatSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { createServer } from 'net';
import { join } from 'path';

const windows = process.platform === 'win32';

export function privateDirectory() {
  const directory = windows
    ? join(process.env.LOCALAPPDATA, 'Millennium', 'LibraryReader')
    : join(process.env.HOME, '.library-reader');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (!windows) {
    const stat = lstatSync(directory);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) {
      throw new Error(`Use a private directory owned by your user at ${directory} (mode 700).`);
    }
  }
  return directory;
}

export async function readLibrary(op = 'library', args = {}) {
  const id = randomBytes(16).toString('hex');
  const request = join(privateDirectory(), id);
  if (!windows && Buffer.byteLength(request) >= (process.platform === 'darwin' ? 104 : 108)) {
    throw new Error('The home directory path is too long for the library socket.');
  }
  const server = createServer();
  let socket;
  try {
    if (op !== 'library') {
      writeFileSync(request + '.query', JSON.stringify({ ...args, op }), { mode: 0o600, flag: 'wx' });
    }
    server.listen(windows ? `\\\\.\\pipe\\library-reader-${id}` : request);
    await once(server, 'listening');
    if (windows) writeFileSync(request, '', { flag: 'wx' });
    [socket] = await once(server, 'connection', { signal: AbortSignal.timeout(10_000) });
    socket.setTimeout(['edit', 'claim'].includes(op) ? 75_000 : 30_000, () => socket.destroy(new Error('Steam stopped responding.')));
    let data = '';
    for await (const chunk of socket.setEncoding('utf8')) data += chunk;
    const result = JSON.parse(data);
    if (result?.error) throw new Error(result.error);
    if (op === 'library') return result;
    if (result?.op !== op) throw new Error('Update the Library Reader plugin in Steam.');
    return result.data;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('Open Steam and enable Library Reader in Millennium Settings > Plugins.');
    }
    throw error;
  } finally {
    socket?.destroy();
    server.close();
    if (windows) rmSync(request, { force: true });
    if (op !== 'library') rmSync(request + '.query', { force: true });
  }
}
