import {config} from './config.js';
import {createMemoryStore} from './memory-store-factory.js';
import {Router} from './core.js';
import {createMcpHandler} from './mcp.js';
import {validateLocalMissionControl} from './mission-local-control.js';
import {missionShutdown} from './mission-manager.js';
import {createRpcProcessor} from './rpc.js';
import {startHttp, httpSecurityProblem, unauthenticatedHttpProblem} from './http.js';
import {parseTarget} from './providers.js';
import {createDefaultProviderAdapter} from './provider-adapter.js';
import {providerGatewayFetchFromEnv} from './provider-gateway-fetch.js';
import {startStdio} from './stdio.js';
import {ConfigError} from './errors.js';
import {createLogger} from './logger.js';
import {Metrics} from './metrics.js';
import {SERVER_VERSION, SUPPORTED_PROTOCOL_VERSIONS} from './constants.js';
import {assertMemoryStore, assertMemoryStoreMaintenance} from './memory-store.js';
import {startMemoryBackupScheduler} from './memory-backup-scheduler.js';
import {recoverAutomaticMemoryBackupErasures} from './memory-erasure-backups.js';
import {clearRecoveredMemoryErasureGuards} from './memory-erasure-guard.js';
import {recoverConfirmedMemoryErasures} from './memory-erasure-recovery.js';
import {startMissionQueueWorker} from './mission-manager.js';
import {createAcpMissionExecutorFromEnvironment} from './acp-runtime-composition.js';
import {createDockerAcpProfileVerifier} from './docker-acp-profile-verifier.js';
import {createDesktopNativeSessionBinding} from './desktop-native-session-binding.js';

const EX_CONFIG = 78;

/** Start the MCP server on stdio (default) or HTTP (--http). */
export async function serve(argv = [], {acpExecutor, cliExecutor} = {}) {
  if (acpExecutor !== undefined && typeof acpExecutor !== 'function') throw new TypeError('acpExecutor must be supplied by trusted server composition');
  if (cliExecutor !== undefined && typeof cliExecutor !== 'function') throw new TypeError('cliExecutor must be supplied by trusted server composition');
  const readOnly = argv.includes('--read-only');
  const noQueueRecovery = argv.includes('--no-queue-recovery');
  if (noQueueRecovery && argv.includes('--http')) throw new TypeError('queue recovery override is available only over stdio');
  const proposalMaintenance = argv.includes('--proposal-maintenance');
  const controlKeys = ['DZ23_PARALLAX_CONTROL_PROJECT_ID', 'DZ23_PARALLAX_CONTROL_MISSION_ID', 'DZ23_PARALLAX_CONTROL_CAPABILITY'];
  const hasLocalControl = controlKeys.some(key => process.env[key] !== undefined);
  if (hasLocalControl && (argv.includes('--http') || readOnly || proposalMaintenance)) {
    throw new TypeError('Parallax local mission control requires a writable stdio session');
  }
  const localMissionControl = hasLocalControl ? validateLocalMissionControl({
    projectId: process.env[controlKeys[0]], missionId: process.env[controlKeys[1]], ownerCapability: process.env[controlKeys[2]],
  }) : undefined;
  for (const key of controlKeys) delete process.env[key];
  if (readOnly && proposalMaintenance) throw new TypeError('read-only and proposal maintenance modes cannot be combined');
  if (readOnly && argv.includes('--http')) throw new TypeError('read-only mode is available only over stdio');
  if (proposalMaintenance && argv.includes('--http')) throw new TypeError('proposal maintenance mode is available only over stdio');
  const acpProfileEnvironmentKeys = ['DZ23_ACP_PROJECT_ID', 'DZ23_ACP_PROFILE_CATALOG_JSON', 'DZ23_ACP_TASK_PROFILES_JSON'];
  const hasAcpProfileEnvironment = acpProfileEnvironmentKeys.some(key => process.env[key] !== undefined);
  if (hasAcpProfileEnvironment && (acpProfileEnvironmentKeys.some(key => typeof process.env[key] !== 'string' || !process.env[key])
      || acpExecutor !== undefined || argv.includes('--http') || readOnly || proposalMaintenance)) {
    throw new TypeError('ACP profile composition requires a complete trusted stdio-only profile session');
  }
  let cfg;
  let runtimeEnv = process.env;
  let providerGatewayFetch;
  try {
    providerGatewayFetch = readOnly || proposalMaintenance ? null : providerGatewayFetchFromEnv(process.env);
    if (providerGatewayFetch) {
      const bases = Object.fromEntries(Object.entries(providerGatewayFetch.providerBases)
        .filter(([provider, baseURL]) => /^[a-z][a-z0-9_]{0,63}$/.test(provider) && typeof baseURL === 'string')
        .map(([provider, baseURL]) => [`DZ23_${provider.toUpperCase()}_BASE_URL`, baseURL]));
      runtimeEnv = {...process.env, ...bases, DZ23_PROVIDER_GATEWAY_PROVIDERS: providerGatewayFetch.providerIds.join(',')};
    }
    cfg = config(runtimeEnv);
  } catch (error) {
    if (error instanceof TypeError && /Provider gateway/.test(error.message)) error = new ConfigError(error.message);
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${JSON.stringify({ts: new Date().toISOString(), level: 'error', event: 'config_invalid', message: error.message})}\n`);
    process.exit(EX_CONFIG);
  }

  const logger = createLogger({level: cfg.logLevel});
  logger.addSecrets([cfg.token, process.env.DZ23_PROVIDER_GATEWAY_TOKEN]);
  for (const issue of cfg.configIssues) logger[issue.level === 'error' ? 'error' : 'warn']('config_issue', issue);
  if (cfg.configIssues.some(issue => issue.level === 'error')) {
    logger.error('config_invalid', {message: 'fix the configuration errors above before starting; run: dz23-subagents config validate'});
    process.exit(EX_CONFIG);
  }
  let missionAcpExecutor = acpExecutor;
  let desktopNativeBinding;
  if (hasAcpProfileEnvironment) {
    try {
      const nativeBootstrapCapability = process.env.PARALLAX_NATIVE_BOOTSTRAP_CAPABILITY;
      delete process.env.PARALLAX_NATIVE_BOOTSTRAP_CAPABILITY;
      if (nativeBootstrapCapability !== undefined) {
        desktopNativeBinding = createDesktopNativeSessionBinding(process.env.DZ23_ACP_PROJECT_ID, nativeBootstrapCapability);
      }
      missionAcpExecutor = createAcpMissionExecutorFromEnvironment(process.env, cfg,
        {verifyProfile: createDockerAcpProfileVerifier(), ...(desktopNativeBinding ? {nativeSessionHost:desktopNativeBinding.nativeSessionHost} : {})});
    } catch (error) {
      logger.error('acp_profile_composition_invalid', {error_name: error?.name, code: error?.code});
      process.exit(EX_CONFIG);
    }
  }
  const metrics = new Metrics();
  const memory = await createMemoryStore(cfg, {logger, readOnly});
  assertMemoryStore(memory);
  assertMemoryStoreMaintenance(memory);
  if (!readOnly && !proposalMaintenance) {
    const backupErasures = await recoverAutomaticMemoryBackupErasures(cfg.memoryBackupDir);
    if (backupErasures.recovered) logger.warn('memory_backup_erasure_recovered', {count: backupErasures.recovered});
    const recoveredErasures = await memory.recoverErasures();
    if (recoveredErasures.length) logger.warn('memory_erasure_recovered', {count: recoveredErasures.length});
    const confirmedErasures = await recoverConfirmedMemoryErasures(memory, cfg.memoryBackupDir);
    if (confirmedErasures.recovered) logger.warn('memory_confirmed_erasure_recovered', {count: confirmedErasures.recovered});
    const recoveredGuards = await clearRecoveredMemoryErasureGuards(memory);
    if (recoveredGuards) logger.warn('memory_erasure_guards_recovered', {count: recoveredGuards});
  }
  let router;
  try {
    // Provider registry problems (bad base URL, unreadable secret file, unknown rotation provider) are configuration errors.
    const providerAdapter = createDefaultProviderAdapter(runtimeEnv, providerGatewayFetch ? {fetchImpl: providerGatewayFetch} : {});
    router = new Router(cfg, memory, {providerAdapter, logger, metrics});
    for (const entry of cfg.rotation) parseTarget(entry, providerAdapter.registry);
    // Adaptive routing requires the persisted inference verification records.
    // Load them even when shared cooldowns are disabled.
    await router.loadProviderStatus();
  } catch (error) {
    logger.error('config_invalid', {message: `invalid provider configuration: ${String(error?.message).slice(0, 200)}; run: dz23-subagents config validate`});
    process.exit(EX_CONFIG);
  }
  const missionDeps = {router, memory, ...(missionAcpExecutor ? {acpExecutor: missionAcpExecutor} : {}), ...(cliExecutor ? {cliExecutor} : {})};
  const handler = createMcpHandler(router, memory, {logger, metrics, readOnly, ...(localMissionControl ? {localMissionControl} : {}),
    ...(proposalMaintenance ? {toolAllowlist: new Set(['mission_staged_proposals', 'mission_staged_proposals_discard'])} : {}),
    ...(missionAcpExecutor ? {acpExecutor: missionAcpExecutor} : {}), ...(cliExecutor ? {cliExecutor} : {})});
  let server = null;
  let stdio = null;

  if (argv.includes('--http')) {
    if (!cfg.allowHttp) {
      logger.error('http_disabled', {message: 'set DZ23_ALLOW_HTTP=true only after configuring authentication'});
      process.exit(EX_CONFIG);
    }
    const problem = httpSecurityProblem(cfg) || unauthenticatedHttpProblem(cfg) || (cfg.token && cfg.token.length < 32 ? 'HTTP bearer tokens must have at least 32 characters' : null);
    if (problem) {
      logger.error('config_invalid', {message: problem});
      process.exit(EX_CONFIG);
    }
    try {
      server = await startHttp(cfg, router, memory, handler, {logger, metrics});
    } catch (error) {
      logger.error('http_start_failed', {error_name: error?.name, code: error?.code});
      process.exit(1);
    }
    metrics.gauge('http_inflight', () => server.inflight());
    logger.info('server_started', {transport: 'http', host: cfg.host, port: server.address().port, version: SERVER_VERSION, protocol_versions: SUPPORTED_PROTOCOL_VERSIONS, auth_mode: cfg.authMode});
  } else {
    const processRpc = createRpcProcessor(handler, {logger});
    stdio = startStdio({processMessage: (message, ctx) => desktopNativeBinding?.intercept(message) ?? processRpc(message, ctx),
      maxFrameBytes: cfg.maxStdioFrameBytes, maxInflight: cfg.stdioMaxInflight, logger});
    logger.info('server_started', {transport: 'stdio', version: SERVER_VERSION, protocol_versions: SUPPORTED_PROTOCOL_VERSIONS});
  }
  const missionQueueWorker = readOnly || proposalMaintenance || noQueueRecovery ? null : startMissionQueueWorker(missionDeps, {logger});
  const backupScheduler = readOnly || proposalMaintenance ? null : startMemoryBackupScheduler({memory, directory: cfg.memoryBackupDir,
    intervalMs: cfg.memoryBackupIntervalMs, logger, metrics});

  let stopping = false;
  const shutdown = async signal => {
    if (stopping) return;
    stopping = true;
    logger.info('shutdown_started', {signal, grace_ms: cfg.shutdownGraceMs});
    // Allow the five-second bounded backup shutdown to finish after transport drain.
    const hardStop = setTimeout(() => process.exit(1), cfg.shutdownGraceMs * 2 + 7000);
    let shutdownExitCode = 0;
    try {
      // Set the global admission fence and abort active jobs before draining transports.
      // A request already in mission admission is tracked by its launchReady promise.
      const missionStopping = missionShutdown({graceMs: cfg.shutdownGraceMs, closeAdmission: true});
      const queueStopping = missionQueueWorker?.stop(cfg.shutdownGraceMs) || Promise.resolve({settled: true});
      let transportStopping = Promise.resolve({settled: true, pending_count: 0});
      if (server) transportStopping = server.shutdown(cfg.shutdownGraceMs);
      else if (stdio) {
        stdio.stop();
        let timer;
        const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(false), cfg.shutdownGraceMs); });
        const settled = await Promise.race([stdio.idle().then(() => true), timeout]);
        clearTimeout(timer);
        transportStopping = Promise.resolve({settled, pending_count: settled ? 0 : stdio.inflight()});
      }
      const [missionStop, queueStop, transportStop] = await Promise.all([missionStopping, queueStopping, transportStopping]);
      if (!missionStop.settled || !queueStop.settled || !transportStop.settled) {
        logger.error('shutdown_unconfirmed', {mission_pending: missionStop.pending.length,
          queue_settled: queueStop.settled, transport_pending: transportStop.pending_count});
        // Do not close mission storage while an executor, queue scan, or request handler may still write.
        shutdownExitCode = 1;
      } else {
        await backupScheduler?.stop();
      }
    } finally {
      if (shutdownExitCode === 0) memory.close?.();
      logger.info(shutdownExitCode === 0 ? 'shutdown_completed' : 'shutdown_unconfirmed', {signal});
      process.exit(shutdownExitCode);
    }
  };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { shutdown(signal); });
}
