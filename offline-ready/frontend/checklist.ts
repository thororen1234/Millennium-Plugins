import type { AppDetails, SteamAppOverview } from 'millennium';

export type Tests = Record<number, number>;
export type Details = Pick<AppDetails, 'eCloudStatus' | 'eDisplayStatus' | 'nBuildID' | 'iInstallFolder'>;

const statuses: Record<number, string> = {
  1: 'Launching', 2: 'Uninstalling', 3: 'Installing', 4: 'Running', 5: 'Validating',
  6: 'Updating', 7: 'Downloading', 8: 'Synchronizing', 9: 'Installation needed',
  10: 'Preload available', 12: 'Region restricted', 13: 'Not released', 14: 'Unsupported platform',
  16: 'Preloaded', 17: 'Borrowed copy locked', 18: 'Update paused', 19: 'Update queued',
  20: 'Update required', 21: 'Updates disabled', 22: 'Download paused', 23: 'Download queued',
  24: 'Download required', 25: 'Downloads disabled', 26: 'License pending', 27: 'License expired',
  28: 'License needed', 29: 'Borrowing needed', 30: 'Guest pass needed', 31: 'Purchase needed',
  32: 'Unavailable', 33: 'Cannot launch', 34: 'Cloud error', 35: 'Cloud saves out of date',
  36: 'Closing', 37: 'Owner locked', 38: 'Download failed', 39: 'Update failed',
};

const cloud: Record<number, string> = {
  4: 'Checking Cloud saves', 5: 'Cloud saves out of sync', 6: 'Uploading saves',
  7: 'Downloading saves', 8: 'Cloud sync failed', 9: 'Cloud conflict', 10: 'Cloud sync pending elsewhere',
};

export const groups = ['Check Steam', 'Launch online', 'Test offline', 'Tested'];

export function checklist(apps: SteamAppOverview[], tests: Tests, details: Record<number, Details>) {
  return apps.filter(app => app.app_type === 1 && app.local_per_client_data?.installed).map(app => {
    const id = app.appid;
    const local = app.local_per_client_data;
    const info = details[id];
    const build = info?.iInstallFolder !== -1 && info?.nBuildID > 0 ? info.nBuildID : 0;
    const status = local.display_status === 11 ? info?.eDisplayStatus ?? 11 : local.display_status;
    const issue = info?.iInstallFolder === -1 ? 'Installation changed. Refresh the list.'
      : status !== 11 ? statuses[status] ?? 'Launch status unknown'
      : cloud[info?.eCloudStatus ?? local.cloud_status];
    const tested = !!build && build === tests[id];
    const group = issue ? 0 : tested ? 3 : app.rt_last_time_locally_played ? 2 : 1;
    const reason = issue || (tested ? 'Tested offline on build ' + build
      : !app.rt_last_time_locally_played ? 'No launch recorded on this device'
      : !tests[id] ? 'No offline test recorded'
      : !build ? 'Build unverified' : 'Build changed since your test');
    return { id, name: app.display_name || String(id), group, reason, build, tested, canTest: !!build && !issue && !tested };
  }).sort((a, b) => a.group - b.group || a.name.localeCompare(b.name));
}
