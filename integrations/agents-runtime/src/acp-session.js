import {EventEmitter} from 'node:events';
import path from 'node:path';
import {SERVER_VERSION} from './constants.js';

const DEFAULT_CANCEL_CLOSE_WAIT_MS = 1000;

function settleWithin(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise.then(() => true, () => false),
    new Promise(resolve => { timer = setTimeout(() => resolve(null), timeoutMs); })
  ]).finally(() => clearTimeout(timer));
}

function stateError(state, operation) {
  return Object.assign(new Error(`ACP session cannot ${operation} while ${state}`), {code: 'acp_session_state'});
}

function sessionError(code, message) { return Object.assign(new Error(message), {code}); }

function validSessionId(value) {
  return typeof value === 'string' && Boolean(value.trim()) && value.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(value);
}

function readModelOptions(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 64) throw sessionError('acp_protocol_error', 'ACP configOptions is invalid or exceeds its limit');
  const ids = new Set();
  const models = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || typeof item.id !== 'string' || !item.id.trim()
        || item.id.length > 128 || ids.has(item.id)) throw sessionError('acp_protocol_error', 'ACP config option identifier is invalid or duplicated');
    ids.add(item.id);
    if (item.category !== 'model' && item.id !== 'model') continue;
    if (item.type !== 'select' || typeof item.currentValue !== 'string' || !Array.isArray(item.options) || item.options.length > 256) {
      throw sessionError('acp_protocol_error', 'ACP model config option is invalid');
    }
    const grouped = item.options.some(option => option && typeof option === 'object' && Array.isArray(option.options));
    if (grouped && item.options.some(option => !option || typeof option !== 'object' || !Array.isArray(option.options)
        || typeof option.group !== 'string' || typeof option.name !== 'string')) {
      throw sessionError('acp_protocol_error', 'ACP model option groups are invalid or mixed with flat values');
    }
    const flatOptions = grouped ? item.options.flatMap(group => group.options) : item.options;
    if (flatOptions.length > 256) throw sessionError('acp_protocol_error', 'ACP model option value limit exceeded');
    const values = new Set();
    const options = flatOptions.map(option => {
      if (!option || typeof option !== 'object' || Array.isArray(option) || typeof option.value !== 'string'
          || !option.value.trim() || option.value.length > 256 || typeof option.name !== 'string' || option.name.length > 256
          || values.has(option.value)) throw sessionError('acp_protocol_error', 'ACP model config option value is invalid or duplicated');
      values.add(option.value);
      return {value: option.value, name: option.name,
        ...(typeof option.description === 'string' ? {description: option.description.slice(0, 1024)} : {})};
    });
    if (!values.has(item.currentValue)) throw sessionError('acp_protocol_error', 'ACP current model is not advertised');
    models.push({configId: item.id, currentValue: item.currentValue, options});
  }
  return models;
}

/** ACP v1 lifecycle for a peer supplied by the caller. It grants no client tools. */
export class AcpSession extends EventEmitter {
  #peer;
  #state = 'new';
  #sessionId;
  #agentCapabilities;
  #modelOptions = [];
  #readTextFile;
  #writeTextFile;
  #writeQueue = Promise.resolve();
  #pendingWrites = new Set();
  #notificationHandler;
  #operations = new Set();
  #activePrompt;
  #closePromise;

  constructor({peer, readTextFile, writeTextFile} = {}) {
    super();
    if (!peer || typeof peer.request !== 'function' || typeof peer.notify !== 'function' || typeof peer.on !== 'function') {
      throw new TypeError('an ACP JSON-RPC peer is required');
    }
    if (readTextFile !== undefined && typeof readTextFile !== 'function') throw new TypeError('readTextFile must be a function');
    if (writeTextFile !== undefined && typeof writeTextFile !== 'function') throw new TypeError('writeTextFile must be a function');
    if (typeof peer.setRequestHandler !== 'function') throw new TypeError('peer must support client request handlers');
    this.#peer = peer;
    this.#readTextFile = readTextFile;
    this.#writeTextFile = writeTextFile;
    peer.setRequestHandler((method, params) => this.#handleClientRequest(method, params));
    this.#notificationHandler = notification => {
      if (notification.method !== 'session/update') {
        this.emit('notification', notification);
        return;
      }
      const params = notification.params;
      if (!params || typeof params !== 'object' || Array.isArray(params) || typeof params.sessionId !== 'string'
          || !params.update || typeof params.update !== 'object' || Array.isArray(params.update)) {
        this.emit('protocolError', sessionError('acp_protocol_error', 'invalid ACP session/update notification'));
        return;
      }
      if (this.#sessionId && params.sessionId === this.#sessionId && params.update.sessionUpdate === 'config_option_update') {
        try {
          this.#modelOptions = readModelOptions(params.update.configOptions);
          this.emit('modelOptions', this.modelOptions);
        } catch (error) {
          this.#modelOptions = [];
          this.#state = 'uncertain';
          this.emit('protocolError', error);
        }
      }
      if (this.#sessionId && params.sessionId === this.#sessionId) this.emit('update', params.update);
    };
    peer.on('notification', this.#notificationHandler);
    peer.on('close', this.#onPeerClose);
  }

  get state() { return this.#state; }
  get sessionId() { return this.#sessionId; }
  get agentCapabilities() { return this.#agentCapabilities ? structuredClone(this.#agentCapabilities) : null; }
  get modelOptions() { return structuredClone(this.#modelOptions); }

  #beginOperation(externalSignal) {
    if (this.#state === 'closed') throw stateError(this.#state, 'start an operation');
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (externalSignal?.aborted) controller.abort();
    else externalSignal?.addEventListener('abort', abort, {once: true});
    const operation = {controller, dispose: () => externalSignal?.removeEventListener('abort', abort)};
    this.#operations.add(operation);
    return operation;
  }

  #finishOperation(operation) {
    operation.dispose();
    this.#operations.delete(operation);
  }

  async initialize({clientInfo = {name: 'Parallax', version: SERVER_VERSION}, timeoutMs} = {}) {
    if (this.#state !== 'new') throw stateError(this.#state, 'initialize');
    if (!clientInfo || typeof clientInfo.name !== 'string' || !clientInfo.name.trim()
        || typeof clientInfo.version !== 'string' || !clientInfo.version.trim()) {
      throw new TypeError('clientInfo requires a non-empty name and version');
    }
    this.#state = 'initializing';
    const operation = this.#beginOperation();
    try {
      const result = await this.#peer.request('initialize', {
        protocolVersion: 1,
        clientInfo: {name: clientInfo.name, version: clientInfo.version},
        clientCapabilities: this.#readTextFile || this.#writeTextFile
          ? {fs: {...(this.#readTextFile ? {readTextFile: true} : {}), ...(this.#writeTextFile ? {writeTextFile: true} : {})}}
          : {}
      }, {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during initialize');
      if (!result || typeof result !== 'object' || result.protocolVersion !== 1
          || (result.authMethods !== undefined && !Array.isArray(result.authMethods))) {
        throw sessionError('acp_protocol_mismatch', 'ACP agent did not negotiate protocol version 1');
      }
      this.#agentCapabilities = result.agentCapabilities && typeof result.agentCapabilities === 'object'
        && !Array.isArray(result.agentCapabilities) ? result.agentCapabilities : {};
      this.#state = 'initialized';
      return {protocolVersion: 1, agentCapabilities: this.agentCapabilities,
        authMethods: result.authMethods ?? [], agentInfo: result.agentInfo ?? null};
    } catch (error) {
      if (this.#state !== 'closed') this.#state = 'failed';
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }

  /** Query model choices before session/new only when the agent advertises ACP session options. */
  async getSessionOptions({cwd, timeoutMs} = {}) {
    if (this.#state !== 'initialized') throw stateError(this.#state, 'query session options');
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new TypeError('cwd must be an absolute path');
    const capability = this.#agentCapabilities?.sessionCapabilities?.options;
    if (!capability || typeof capability !== 'object' || Array.isArray(capability)) {
      throw sessionError('acp_session_options_unavailable', 'ACP agent did not advertise session/options support');
    }
    this.#state = 'reading_options';
    const operation = this.#beginOperation();
    try {
      const result = await this.#peer.request('session/options', {cwd},
        {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during session/options');
      const models = readModelOptions(result?.configOptions);
      this.#state = 'initialized';
      return models;
    } catch (error) {
      if (this.#state !== 'closed') {
        this.#state = error.code === 'acp_remote_error' && this.#peer.closed !== true ? 'initialized' : 'uncertain';
      }
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }

  async newSession({cwd, timeoutMs} = {}) {
    if (this.#state !== 'initialized') throw stateError(this.#state, 'create a session');
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new TypeError('cwd must be an absolute path');
    this.#state = 'creating_session';
    const operation = this.#beginOperation();
    try {
      const result = await this.#peer.request('session/new', {cwd, mcpServers: []},
        {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during session/new');
      if (!result || !validSessionId(result.sessionId)) {
        throw sessionError('acp_protocol_error', 'ACP session/new returned no valid sessionId');
      }
      this.#modelOptions = readModelOptions(result.configOptions);
      this.#sessionId = result.sessionId;
      this.#state = 'ready';
      this.emit('modelOptions', this.modelOptions);
      return this.#sessionId;
    } catch (error) {
      if (this.#state === 'closed') {
        if (error.code === 'ABORT_ERR' || error.code === 'ETIMEDOUT') {
          throw sessionError('acp_session_uncertain', 'ACP session/new may have succeeded remotely before close; do not retry without reconciliation');
        }
        throw error;
      }
      if (error.code === 'acp_remote_error' && error.rpcCode === -32000) {
        this.#state = 'auth_required';
        throw sessionError('acp_auth_required', 'ACP agent requires authentication; this session client has no authentication flow');
      }
      if (error.code === 'ETIMEDOUT' || error.code === 'ABORT_ERR' || this.#peer.closed === true) {
        this.#state = 'uncertain';
        throw sessionError('acp_session_uncertain', 'ACP session/new may have succeeded remotely; do not retry without reconciliation');
      }
      this.#state = 'failed';
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }
  /** Load a persisted ACP session only when the agent explicitly advertises v1 loadSession. */
  async loadSession(sessionId, {cwd, timeoutMs} = {}) {
    if (this.#state !== 'initialized') throw stateError(this.#state, 'load a session');
    if (!validSessionId(sessionId)) {
      throw new TypeError('sessionId must be a bounded opaque string');
    }
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new TypeError('cwd must be an absolute path');
    if (this.#agentCapabilities?.loadSession !== true) {
      throw sessionError('acp_session_load_unavailable', 'ACP agent did not advertise session/load support');
    }
    this.#state = 'loading_session';
    // ACP replays history through session/update before the request resolves.
    this.#sessionId = sessionId;
    const operation = this.#beginOperation();
    try {
      const result = await this.#peer.request('session/load', {sessionId, cwd, mcpServers: []},
        {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during session/load');
      this.#modelOptions = readModelOptions(result?.configOptions);
      this.#state = 'ready';
      this.emit('modelOptions', this.modelOptions);
      return this.#sessionId;
    } catch (error) {
      if (this.#state === 'closed') {
        if (error.code === 'ABORT_ERR' || error.code === 'ETIMEDOUT') {
          throw sessionError('acp_session_uncertain', 'ACP session/load may have attached remotely before close; do not retry without reconciliation');
        }
        throw error;
      }
      this.#sessionId = undefined;
      if (error.code === 'acp_remote_error' && this.#peer.closed !== true) this.#state = 'initialized';
      else this.#state = 'uncertain';
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }
  /** Apply only an exact model value advertised by this ACP session. */
  async setModel(value, {configId, timeoutMs} = {}) {
    if (this.#state !== 'ready') throw stateError(this.#state, 'change the model');
    if (typeof value !== 'string' || !value.trim() || value.length > 256) throw new TypeError('model value must be a bounded non-empty string');
    const option = configId === undefined
      ? (this.#modelOptions.length === 1 ? this.#modelOptions[0] : undefined)
      : this.#modelOptions.find(item => item.configId === configId);
    if (!option || !option.options.some(item => item.value === value)) {
      throw sessionError('acp_model_not_advertised', 'Requested ACP model is not in the current session options');
    }
    const operation = this.#beginOperation();
    this.#state = 'configuring_model';
    try {
      const result = await this.#peer.request('session/set_config_option', {
        sessionId: this.#sessionId, configId: option.configId, value
      }, {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session was closed during model selection');
      if (!Array.isArray(result?.configOptions)) throw sessionError('acp_protocol_error', 'ACP model selection response omitted configOptions');
      const next = readModelOptions(result?.configOptions);
      const applied = next.find(item => item.configId === option.configId);
      if (!applied) throw sessionError('acp_protocol_error', 'ACP model selection response omitted the selected model option');
      if (applied.currentValue !== value) {
        this.#modelOptions = next;
        this.#state = 'ready';
        throw sessionError('acp_model_selection_not_applied', 'ACP agent did not confirm the requested model selection');
      }
      this.#modelOptions = next;
      this.#state = 'ready';
      this.emit('modelOptions', this.modelOptions);
      return {configId: applied.configId, model: applied.currentValue, options: this.modelOptions};
    } catch (error) {
      if (this.#state !== 'closed') {
        this.#state = (error.code === 'acp_remote_error' || error.code === 'acp_model_selection_not_applied')
          && this.#peer.closed !== true ? 'ready' : 'uncertain';
      }
      throw error;
    } finally {
      this.#finishOperation(operation);
    }
  }
  async prompt(text, {signal, timeoutMs} = {}) {
    if (this.#state !== 'ready') throw stateError(this.#state, 'send a prompt');
    if (typeof text !== 'string' || !text.trim()) throw new TypeError('prompt text must be non-empty');
    if (signal?.aborted) throw Object.assign(new Error('ACP prompt cancelled'), {code: 'ABORT_ERR'});
    this.#state = 'prompting';
    const operation = this.#beginOperation();
    let cancelSent;
    let cancellationRequested = false;
    let cancellationReason = null;
    const requestCancellation = (reason = 'caller') => {
      if (cancellationRequested) return cancelSent;
      cancellationRequested = true;
      cancellationReason = reason;
      cancelSent = Promise.resolve().then(() => this.#peer.notify('session/cancel', {sessionId: this.#sessionId}))
        .then(() => true, () => false);
      return cancelSent;
    };
    const onAbort = () => requestCancellation('caller');
    signal?.addEventListener('abort', onAbort, {once: true});
    let finishPrompt;
    const promptFinished = new Promise(resolve => { finishPrompt = resolve; });
    const activePrompt = {operation, requestCancellation, finished: promptFinished};
    this.#activePrompt = activePrompt;
    try {
      const result = await this.#peer.request('session/prompt', {
        sessionId: this.#sessionId,
        prompt: [{type: 'text', text}]
      }, {signal: operation.controller.signal, ...(timeoutMs === undefined ? {} : {timeoutMs})});
      if (!result || typeof result.stopReason !== 'string' || !result.stopReason) {
        this.#state = 'uncertain';
        throw sessionError('acp_protocol_error', 'ACP session/prompt returned no valid stopReason');
      }
      if (this.#state === 'closed') {
        if (result.stopReason === 'cancelled') activePrompt.cancellationConfirmed = true;
        throw sessionError('acp_session_closed', 'ACP session was closed during prompt');
      }
      this.#state = 'finishing_prompt';
      const writeResults = this.#pendingWrites.size ? await Promise.allSettled([...this.#pendingWrites]) : [];
      if (this.#state === 'closed') {
        if (result.stopReason === 'cancelled') activePrompt.cancellationConfirmed = true;
        throw sessionError('acp_session_closed', 'ACP session was closed during staged writes');
      }
      if (result.stopReason !== 'cancelled' && writeResults.some(item => item.status === 'rejected')) {
        throw sessionError('acp_write_failed', 'An ACP staged file write failed before the prompt completed');
      }
      if (cancellationRequested && result.stopReason !== 'cancelled') {
        const sent = await settleWithin(cancelSent, DEFAULT_CANCEL_CLOSE_WAIT_MS);
        if (sent !== true) {
          this.#state = 'uncertain';
          throw sessionError('acp_cancel_unconfirmed', 'ACP cancellation delivery is uncertain; session cannot be reused');
        }
      }
      this.#state = 'ready';
      if (cancellationRequested && result.stopReason === 'cancelled') {
        const error = cancellationReason === 'permission_denied'
          ? sessionError('acp_permission_cancelled', 'ACP prompt cancelled because permission was not granted')
          : Object.assign(new Error('ACP prompt cancelled'), {code: 'ABORT_ERR'});
        error.cancellationConfirmed = true;
        throw error;
      }
      return result;
    } catch (error) {
      if (error.cancellationConfirmed) {
        this.#state = 'ready';
        throw error;
      }
      if (this.#state === 'closed') {
        throw error;
      } else if (error.code === 'ETIMEDOUT' || error.code === 'ABORT_ERR') {
        this.#state = 'uncertain';
        if (!cancellationRequested) requestCancellation('timeout');
      } else if (error.code === 'acp_cancel_unconfirmed') {
        this.#state = 'uncertain';
        throw error;
      } else if (error.code === 'acp_remote_error' && error.rpcCode === -32000) {
        this.#state = 'auth_required';
        throw sessionError('acp_auth_required', 'ACP agent requires authentication; this session client has no authentication flow');
      } else if (error.code === 'acp_remote_error' && this.#peer.closed !== true) {
        this.#state = 'uncertain';
      } else {
        this.#state = 'failed';
      }
      throw error;
    } finally {
      signal?.removeEventListener('abort', onAbort);
      if (this.#activePrompt === activePrompt) this.#activePrompt = null;
      finishPrompt();
      this.#finishOperation(operation);
    }
  }

  close({cancelTimeoutMs = DEFAULT_CANCEL_CLOSE_WAIT_MS} = {}) {
    if (this.#closePromise) return this.#closePromise;
    if (!Number.isSafeInteger(cancelTimeoutMs) || cancelTimeoutMs < 1 || cancelTimeoutMs > 30_000) {
      throw new RangeError('cancelTimeoutMs is outside its allowed range');
    }
    let resolveClose;
    let rejectClose;
    this.#closePromise = new Promise((resolve, reject) => { resolveClose = resolve; rejectClose = reject; });
    this.#state = 'closed';
    this.#peer.removeListener('notification', this.#notificationHandler);
    this.#peer.removeListener('close', this.#onPeerClose);
    const activePrompt = this.#activePrompt;
    const cleanup = (async () => {
      let cancelConfirmed = null;
      if (activePrompt) {
        activePrompt.requestCancellation('close');
        const settled = await settleWithin(activePrompt.finished, cancelTimeoutMs);
        cancelConfirmed = settled === true && activePrompt.cancellationConfirmed === true;
      }
      const writes = [...this.#pendingWrites];
      const writesSettled = writes.length === 0 || await settleWithin(Promise.allSettled(writes), cancelTimeoutMs) === true;
      for (const operation of this.#operations) operation.controller.abort();
      return {cancelConfirmed, writesSettled};
    })();
    let listenerError;
    try { this.emit('close'); } catch (error) { listenerError = error; }
    cleanup.then(result => {
      if (listenerError) {
        const failure = sessionError('acp_close_listener_error', 'ACP session close listener failed');
        failure.cause = listenerError;
        failure.closeResult = result;
        rejectClose(failure);
      } else resolveClose(result);
    }, rejectClose);
    return this.#closePromise;
  }

  async #handleClientRequest(method, params) {
    if (method === 'session/request_permission') {
      if (!params || typeof params !== 'object' || Array.isArray(params)
          || typeof params.sessionId !== 'string' || params.sessionId !== this.#sessionId
          || !params.toolCall || typeof params.toolCall !== 'object' || Array.isArray(params.toolCall)
          || typeof params.toolCall.toolCallId !== 'string' || !params.toolCall.toolCallId
          || !Array.isArray(params.options) || this.#state !== 'prompting' || !this.#activePrompt) {
        throw sessionError('acp_invalid_params', 'invalid ACP permission request');
      }
      const sent = await this.#activePrompt.requestCancellation('permission_denied');
      if (sent !== true) {
        this.#state = 'uncertain';
        throw sessionError('acp_cancel_unconfirmed', 'ACP cancellation delivery is uncertain; permission was not granted');
      }
      return {handled: true, result: {outcome: {outcome: 'cancelled'}}};
    }
    if (method === 'fs/write_text_file' && this.#writeTextFile) {
      if (!params || typeof params !== 'object' || Array.isArray(params)
          || typeof params.sessionId !== 'string' || !params.sessionId || params.sessionId !== this.#sessionId
          || typeof params.path !== 'string' || params.path.includes('\0') || !path.isAbsolute(params.path)
          || typeof params.content !== 'string' || Buffer.byteLength(params.content, 'utf8') > 256 * 1024) {
        throw sessionError('acp_invalid_params', 'invalid ACP filesystem write request');
      }
      if (this.#state !== 'prompting' || !this.#activePrompt) return undefined;
      const sessionId = this.#sessionId;
      const write = this.#writeQueue.then(async () => {
        if (this.#state !== 'prompting' || !this.#activePrompt || this.#sessionId !== sessionId) {
          throw sessionError('acp_session_state', 'ACP staged write arrived after its prompt ended');
        }
        await this.#writeTextFile({sessionId, path: params.path, content: params.content});
      });
      this.#writeQueue = write.catch(() => undefined);
      let tracked;
      tracked = write.finally(() => this.#pendingWrites.delete(tracked));
      this.#pendingWrites.add(tracked);
      await tracked;
      if (this.#state === 'closed') throw sessionError('acp_session_closed', 'ACP session closed during filesystem write');
      return {handled: true, result: {}};
    }
    if (method !== 'fs/read_text_file' || !this.#readTextFile) return undefined;
    if (!params || typeof params !== 'object' || Array.isArray(params)
        || typeof params.sessionId !== 'string' || !params.sessionId
        || params.sessionId !== this.#sessionId
        || typeof params.path !== 'string' || params.path.includes('\0') || !path.isAbsolute(params.path)
        || ((params.line !== undefined && params.line !== null) && (!Number.isSafeInteger(params.line) || params.line < 0))
        || ((params.limit !== undefined && params.limit !== null) && (!Number.isSafeInteger(params.limit) || params.limit < 0 || params.limit > 10_000))) {
      throw sessionError('acp_invalid_params', 'invalid ACP filesystem request');
    }
    if (this.#state !== 'ready' && this.#state !== 'prompting') return undefined;
    const sessionId = this.#sessionId;
    const content = await this.#readTextFile({sessionId, path: params.path,
      ...(params.line === undefined || params.line === null ? {} : {line: params.line}),
      ...(params.limit === undefined || params.limit === null ? {} : {limit: params.limit})});
    if (this.#state === 'closed' || this.#sessionId !== sessionId) {
      throw sessionError('acp_session_closed', 'ACP session closed during filesystem request');
    }
    if (typeof content !== 'string') throw sessionError('acp_capability_denied', 'ACP filesystem reader returned an invalid result');
    return {handled: true, result: {content}};
  }

  #onPeerClose = () => {
    if (this.#state !== 'closed') this.#state = 'failed';
  };
}
