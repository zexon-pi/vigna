import fs from 'node:fs';
import { getQuickJS, shouldInterruptAfterDeadline } from 'quickjs-emscripten';

const MAX_MEMORY_BYTES = 32 * 1024 * 1024;
const MAX_STACK_BYTES = 512 * 1024;

const raw = fs.readFileSync(0, 'utf-8');
const { code, input, config, isPlugin, timeoutMs } = JSON.parse(raw);

const effectiveTimeout = Math.min(
  Math.max(Math.floor(Number(timeoutMs) || (isPlugin ? 4000 : 2000)), 100),
  10_000
);

const QuickJS = await getQuickJS();
const rt = QuickJS.newRuntime();
rt.setMemoryLimit(MAX_MEMORY_BYTES);
rt.setMaxStackSize(MAX_STACK_BYTES);
rt.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + effectiveTimeout));

const ctx = rt.newContext();

try {
  const inputHandle = ctx.newString(JSON.stringify(input ?? {}));
  ctx.setProp(ctx.global, '__inputJson', inputHandle);
  inputHandle.dispose();

  const configHandle = ctx.newString(JSON.stringify(config ?? {}));
  ctx.setProp(ctx.global, '__configJson', configHandle);
  configHandle.dispose();

  if (isPlugin) {
    const wrapped = `(function() {
      const input = JSON.parse(__inputJson);
      const config = JSON.parse(__configJson);
      delete globalThis.__inputJson;
      delete globalThis.__configJson;
      globalThis.__asyncDone = false;
      globalThis.__asyncOk = false;
      globalThis.__asyncResultJson = '__UNDEFINED__';
      globalThis.__asyncError = '';
      Promise.resolve((async function(config, input) {\n${code}\n})(config, input)).then(
        function(v) {
          globalThis.__asyncOk = true;
          globalThis.__asyncResultJson = v === undefined ? '__UNDEFINED__' : JSON.stringify(v);
          globalThis.__asyncDone = true;
        },
        function(err) {
          globalThis.__asyncOk = false;
          globalThis.__asyncError = (err && err.message) ? String(err.message) : String(err);
          globalThis.__asyncDone = true;
        }
      );
    })();`;

    const evalRes = ctx.evalCode(wrapped, 'plugin.js');
    if (evalRes.error) {
      const errVal = ctx.dump(evalRes.error);
      evalRes.error.dispose();
      const msg = typeof errVal === 'object' && errVal && 'message' in errVal
        ? String(errVal.message)
        : String(errVal);
      throw new Error(msg);
    }
    evalRes.value.dispose();

    while (rt.hasPendingJob()) {
      const job = rt.executePendingJob();
      if (job.error) {
        const errVal = ctx.dump(job.error);
        job.error.dispose();
        const msg = typeof errVal === 'object' && errVal && 'message' in errVal
          ? String(errVal.message)
          : String(errVal);
        throw new Error(msg);
      }
    }

    const doneHandle = ctx.getProp(ctx.global, '__asyncDone');
    const done = ctx.dump(doneHandle);
    doneHandle.dispose();
    if (!done) {
      throw new Error('Plugin sandbox execution did not settle within timeout');
    }

    const okHandle = ctx.getProp(ctx.global, '__asyncOk');
    const ok = ctx.dump(okHandle);
    okHandle.dispose();

    if (!ok) {
      const errHandle = ctx.getProp(ctx.global, '__asyncError');
      const errMsg = ctx.dump(errHandle);
      errHandle.dispose();
      throw new Error(String(errMsg || 'Sandbox execution failed'));
    }

    const resHandle = ctx.getProp(ctx.global, '__asyncResultJson');
    const resJson = String(ctx.dump(resHandle));
    resHandle.dispose();

    const result = resJson === '__UNDEFINED__' ? undefined : JSON.parse(resJson);
    process.stdout.write(JSON.stringify({ ok: true, result }));
  } else {
    const wrapped = `(function() {
      const input = JSON.parse(__inputJson);
      delete globalThis.__inputJson;
      delete globalThis.__configJson;
      const out = (function(input) {\n${code}\n})(input);
      return out === undefined ? '__UNDEFINED__' : JSON.stringify(out);
    })();`;

    const evalRes = ctx.evalCode(wrapped, 'code-node.js');
    if (evalRes.error) {
      const errVal = ctx.dump(evalRes.error);
      evalRes.error.dispose();
      const msg = typeof errVal === 'object' && errVal && 'message' in errVal
        ? String(errVal.message)
        : String(errVal);
      throw new Error(msg);
    }

    const rawResult = String(ctx.dump(evalRes.value));
    evalRes.value.dispose();

    const result = rawResult === '__UNDEFINED__' ? undefined : JSON.parse(rawResult);
    process.stdout.write(JSON.stringify({ ok: true, result }));
  }
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  process.stdout.write(JSON.stringify({ ok: false, error: message }));
  process.exitCode = 1;
} finally {
  ctx.dispose();
  rt.dispose();
}
