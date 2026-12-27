import {createHash, randomUUID} from 'node:crypto'
import {hostname, userInfo} from 'node:os'

/** Local OS identity only. This does not identify an ACP provider account. */
export function createDesktopNativeSessionBinding(projectId: string, missionId: string) {
  if (!/^parallax-[a-f0-9]{32}$/.test(projectId) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(missionId)) {
    throw new TypeError('Invalid native session binding scope')
  }
  const user = userInfo()
  if (!user.username || !hostname()) throw new Error('Local OS identity is unavailable')
  const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  return {
    version: 1 as const, projectId, missionId,
    principal: digest(['os-principal', process.platform, user.username, user.uid, hostname()]),
    account: digest(['local-os-account', process.platform, user.username, user.uid, hostname()]),
    host: digest(['parallax-desktop-instance', hostname(), randomUUID()]),
  }
}
