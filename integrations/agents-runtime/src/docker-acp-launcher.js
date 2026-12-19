import {parse as parsePosix, normalize as normalizePosix} from 'node:path/posix';
import {isAbsolute as isAbsoluteWin32, normalize as normalizeWin32, parse as parseWin32} from 'node:path/win32';

const REPOSITORY_COMPONENT = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*';
const IMAGE_DIGEST = new RegExp(`^(?:(?:[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?)(?::[0-9]{1,5})?/)?${REPOSITORY_COMPONENT}(?:/${REPOSITORY_COMPONENT})*(?::[A-Za-z0-9_][A-Za-z0-9_.-]{0,127})?@sha256:[a-f0-9]{64}$`);
const LOCAL_IMAGE_ID = /^sha256:[a-f0-9]{64}$/;
const CONTAINER_NAME = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/;

function validateSize(value, name, maxMiB) {
  if (typeof value !== 'string') throw new TypeError(`${name} must be a bounded size in m or g`);
  const match = /^([1-9][0-9]*)(m|g)$/i.exec(value);
  const amount = Number(match?.[1]);
  const mebibytes = match?.[2]?.toLowerCase() === 'g' ? amount * 1024 : amount;
  if (!match || !Number.isSafeInteger(amount) || mebibytes > maxMiB) {
    throw new RangeError(`${name} must be a positive size no greater than ${maxMiB} MiB`);
  }
}

function hostMountSource(workspace, platform) {
  if (typeof workspace !== 'string' || workspace.includes('\0') || /[,\r\n]/.test(workspace)) {
    throw new TypeError('workspace must be an absolute host path without Docker mount separators');
  }
  if (platform === 'win32') {
    if (!isAbsoluteWin32(workspace) || !/^[A-Za-z]:[\\/]/.test(workspace) || workspace.startsWith('\\\\')) {
      throw new TypeError('Windows workspace must be an absolute local drive path; UNC roots are not supported');
    }
    const normalized = normalizeWin32(workspace);
    if (normalized !== workspace && normalized.replaceAll('\\', '/') !== workspace.replaceAll('\\', '/')) {
      throw new TypeError('workspace must be a canonical Windows path without dot segments');
    }
    if (parseWin32(normalized).root === normalized || /[\\/]$/.test(workspace)) throw new TypeError('filesystem root or trailing-separator path cannot be used as a project workspace');
    return normalized.replaceAll('\\', '/');
  }
  if (platform !== 'linux' && platform !== 'darwin') throw Object.assign(new Error('unsupported Docker client host platform'), {code: 'docker_acp_host_unsupported'});
  if (!workspace.startsWith('/') || workspace === '/' || normalizePosix(workspace) !== workspace || workspace.includes('//')
      || workspace.split('/').some(part => part === '.' || part === '..')) {
    throw new TypeError('workspace must be a canonical absolute POSIX host path without parent segments');
  }
  if (parsePosix(workspace).root === workspace || workspace.endsWith('/')) throw new TypeError('filesystem root or trailing-separator path cannot be used as a project workspace');
  return workspace;
}

/**
 * Build a Docker argv for an isolated ACP task with an empty scratch workspace.
 * This only builds arguments: it does not launch Docker or prove container
 * startup, process termination, cleanup, host-path authorization, or image
 * provenance. The host project is deliberately not mounted: ACP file reads must
 * pass through the caller's restricted fs/read_text_file broker. --network none
 * No host workspace is mounted. By default, network is disabled. A task may
 * join only a generated isolated internal network and use its authenticated,
 * exact-host egress proxy.
 */
export function dockerAcpLauncherArgs({image, executable, argv = [], workspace, name,
  network = 'none', proxyUrl, cpus = 2, memory = '2g', pids = 256, tmpfsSize = '64m'} = {}, {hostPlatform = process.platform} = {}) {
  hostMountSource(workspace, hostPlatform);
  if (typeof image !== 'string' || !(IMAGE_DIGEST.test(image) || LOCAL_IMAGE_ID.test(image))) {
    throw new TypeError('image must be an immutable registry digest or local sha256 image ID');
  }
  if (typeof executable !== 'string' || !executable.startsWith('/') || executable.includes('\0')
      || executable === '/' || executable.includes('//') || executable.endsWith('/')
      || executable.split('/').some(part => part === '..' || part === '.')) {
    throw new TypeError('executable must be a canonical absolute POSIX file path inside the image');
  }
  if (!Array.isArray(argv) || argv.some(value => typeof value !== 'string' || value.includes('\0'))) {
    throw new TypeError('argv must contain only strings without NUL bytes');
  }
  if (typeof name !== 'string' || !CONTAINER_NAME.test(name)) throw new TypeError('invalid conservative container name');
  if (network !== 'none' && (typeof network !== 'string' || !/^dz23-egress-[0-9a-f-]{36}$/.test(network))) {
    throw new TypeError('network must be none or a generated per-task egress network');
  }
  const proxyPattern = /^http:\/\/dz23_[A-Za-z0-9_-]{24}:[A-Za-z0-9_-]{48}@dz23-egress-proxy:3128$/;
  if ((network === 'none' && proxyUrl !== undefined) || (network !== 'none' && (typeof proxyUrl !== 'string' || !proxyPattern.test(proxyUrl)))) {
    throw new TypeError('isolated egress network requires its authenticated fixed proxy URL');
  }
  if (!Number.isSafeInteger(cpus) || cpus < 1 || cpus > 8) {
    throw new RangeError('cpus must be an integer from 1 through 8');
  }
  validateSize(memory, 'memory', 16 * 1024);
  if (!Number.isSafeInteger(pids) || pids < 1 || pids > 4096) throw new RangeError('pids must be between 1 and 4096');
  validateSize(tmpfsSize, 'tmpfsSize', 1024);

  return ['run', '-i', '--rm', '--init', '--pull=never', '--name', name, '--network', network, '--ipc=private', '--cap-drop=ALL',
    '--security-opt=no-new-privileges:true', '--read-only', '--user', '65532:65532', '--tmpfs', `/tmp:rw,nosuid,nodev,noexec,size=${tmpfsSize},uid=65532,gid=65532,mode=700`,
    '--tmpfs', `/workspace:rw,nosuid,nodev,noexec,size=${tmpfsSize},uid=65532,gid=65532,mode=700`,
    '--env', 'HOME=/tmp', '--env', 'TMPDIR=/tmp',
    ...(proxyUrl ? ['--env', `HTTP_PROXY=${proxyUrl}`, '--env', `HTTPS_PROXY=${proxyUrl}`, '--env', `ALL_PROXY=${proxyUrl}`] : []),
    '--cpus', String(cpus), '--memory', memory, '--pids-limit', String(pids),
    '--workdir', '/workspace',
    '--entrypoint', executable, image, ...argv];
}

export const dockerAcpLauncherLifecycle = Object.freeze({implemented: false,
  reason: 'Argument builder only; daemon launch, readiness, cancellation, process-tree termination, and cleanup confirmation are not implemented.'});
