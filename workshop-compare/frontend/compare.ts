type Subscription = {
  publishedfileid?: string;
  ulPublishedFileID?: string;
  manifestid?: string;
  disabled_locally?: boolean;
};

type List = Map<string, { version: string; state: string }>;

function validId(id: string) {
  return /^[1-9]\d{0,19}$/.test(id) && BigInt(id) <= 18446744073709551615n;
}

export function subscriptions(items: Subscription[]): List {
  const list: List = new Map();
  for (const item of items) {
    const id = item.publishedfileid || item.ulPublishedFileID;
    if (typeof id !== 'string' || !validId(id) || list.has(id)) throw Error('Invalid Workshop item ID.');
    const version = item.manifestid;
    list.set(id, {
      version: typeof version === 'string' && validId(version) ? version : '?',
      state: item.disabled_locally === false ? 'on' : item.disabled_locally === true ? 'off' : '?',
    });
  }
  return list;
}

export function share(appId: number, list: List) {
  const lines = ['WC1 ' + appId + ' ' + list.size];
  for (const [id, item] of list) lines.push([id, item.version, item.state].join(' '));
  return lines.join('\n');
}

export function parse(appId: number, text: string): List {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const match = /^WC1 (\d+) (\d+)$/.exec(header);
  if (!match) throw Error('Paste a Workshop Compare list.');
  if (match[1] !== String(appId)) throw Error('This list is for a different game.');
  if (Number(match[2]) !== lines.length) throw Error('Paste the entire list.');
  const list: List = new Map();
  for (const line of lines) {
    const [id, version, state, extra] = line.split(' ');
    if (!validId(id) || (version !== '?' && !validId(version)) ||
      !['on', 'off', '?'].includes(state) || extra !== undefined || list.has(id)) {
      throw Error('Invalid item in the shared list.');
    }
    list.set(id, { version, state });
  }
  return list;
}

export function compare(local: List, friend: List) {
  const differences = [];
  let shared = 0;
  let unknown = 0;
  for (const [id, other] of friend) {
    const mine = local.get(id);
    if (!mine) {
      differences.push({ id, label: 'Missing here' });
      continue;
    }
    shared++;
    const changes = [];
    if (mine.version === '?' || other.version === '?') unknown++;
    else if (mine.version !== other.version) changes.push('Different version');
    if (mine.state !== '?' && other.state !== '?' && mine.state !== other.state) {
      changes.push(mine.state === 'off' ? 'Disabled here' : 'Disabled for friend');
    }
    if (changes.length) differences.push({ id, label: changes.join(' · ') });
  }
  for (const id of local.keys()) {
    if (!friend.has(id)) differences.push({ id, label: 'Only here' });
  }
  return { differences, shared, unknown };
}
