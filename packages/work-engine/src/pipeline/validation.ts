import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  atomicJSON,
  fileMap,
  hashFile,
  inside,
  json,
  sha,
  sourceGraph,
  stable,
  verifyExactMap,
  walk,
} from '../lib/files';
import { TOOLS } from '../lib/paths';
import { command } from '../lib/process';
import { type Project, type Target, targetIdentity } from '../project';
import { locked } from '../state/lock';
import { browser } from '../video/browser';
import { startPreview } from '../video/preview';
import { checkScenes } from '../video/scenes/check';
import { planScenes } from '../video/scenes/plan';
import { prepareRuntime } from './runtime';
import { targetScope } from './scope';

interface ValidationReport {
  status: string;
  key: string;
  input: { key: string };
  directory: string;
  files: Record<string, string>;
  checks: { id: string; status: string; key?: string; carriedFrom?: string }[];
  /** Scene identity at check time; incremental check scripts diff against the previous report. */
  scenes?: Record<string, { key: string; range: [number, number] }>;
  createdAt: string;
}
const latestPath = (p: Project) => join(p.root, '.bcr/build/validation.json');
const checkFiles = (p: Project, check: { id: string; command: string[] }) => {
  const script = check.command[1];
  if (!script || !existsSync(join(p.root, script))) {
    throw new Error(`验收命令需声明本期脚本: ${check.id}`);
  }
  return /\.[jt]sx?$/.test(script) ? sourceGraph(p.root, script) : [inside(p.root, script)];
};
export function validationIdentity(p: Project, t: Target) {
  const checks = p.config.validation?.checks ?? [];
  const files = checks.flatMap((check) => checkFiles(p, check));
  return sha(
    stable({
      input: targetIdentity(p, t).key,
      checks,
      files: fileMap(p.root, files),
      validator: hashFile(import.meta.filename),
      reviewProtocol: hashFile(join(TOOLS, 'src/video/review.ts')),
    }),
  );
}

export function validationStatus(p: Project, t: Target) {
  if (!p.config.validation || (p.config.validation.target ?? 'main') !== t.id) {
    return { configured: false, fresh: true };
  }
  try {
    const key = validationIdentity(p, t);
    const report = existsSync(latestPath(p)) ? json<ValidationReport>(latestPath(p)) : undefined;
    const fresh =
      report?.status === 'passed' &&
      report.key === key &&
      report.input.key === targetIdentity(p, t).key &&
      verifyExactMap(inside(p.root, report.directory), report.files);
    return {
      configured: true,
      fresh,
      key,
      report: fresh ? report : undefined,
      reason: fresh ? undefined : '验收缺失或已过期，请执行 qa',
    };
  } catch (error) {
    return {
      configured: true,
      fresh: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}
export function assertValidation(p: Project, t: Target) {
  const status = validationStatus(p, t);
  if (!status.fresh) {
    throw new Error(status.reason);
  }
  return status;
}

export async function validate(p: Project, t: Target, force = false) {
  const scope = targetScope(p, t);
  if (scope.runtime) {
    prepareRuntime(p);
  }
  if (!p.config.validation) {
    throw new Error('未配置本期验收');
  }
  const configuration = p.config.validation;
  return locked(`qa:${p.id}`, async () => {
    const existing = validationStatus(p, t);
    if (!force && existing.fresh && existing.report) {
      return { ...existing.report, cached: true };
    }
    const key = validationIdentity(p, t);
    const input = targetIdentity(p, t);
    // Last passed report lets check scripts rescan only what changed instead of
    // every frame; scripts opt in and stay responsible for coverage claims.
    const previousReport = (() => {
      try {
        const report = existsSync(latestPath(p))
          ? json<ValidationReport>(latestPath(p))
          : undefined;
        return report?.status === 'passed' ? report : undefined;
      } catch {
        return undefined;
      }
    })();
    const scenes = await sceneMap(p, t);
    const directory = join(p.root, '.bcr/reports', input.key, randomUUID());
    mkdirSync(directory, { recursive: true });
    // Carried checks keep their evidence: seed the new directory with the previous
    // artifacts; fresh check outputs overwrite them as they run.
    if (previousReport) {
      const previousDirectory = join(p.root, previousReport.directory);
      if (inside(p.root, previousDirectory) && existsSync(previousDirectory)) {
        cpSync(previousDirectory, directory, { recursive: true, force: false });
      }
    }
    const preview = await startPreview(p, t);
    if (preview.input.key !== input.key) {
      preview.stop();
      throw new Error('验收预览身份不一致');
    }
    const checks = [];
    try {
      for (const check of configuration.checks) {
        // A check whose script and render inputs are unchanged since the last passing
        // report carries over instead of re-running; this is what makes fixing one
        // failing check not re-run every other full-frame scan.
        const key = sha(
          stable({
            id: check.id,
            command: check.command,
            files: fileMap(p.root, checkFiles(p, check)),
            input: input.key,
            validator: hashFile(import.meta.filename),
          }),
        );
        const carried = previousReport?.checks.find(
          (entry) => entry.id === check.id && entry.key === key,
        );
        if (carried) {
          checks.push({
            id: check.id,
            status: 'passed',
            key,
            carriedFrom: previousReport!.createdAt,
          });
          continue;
        }
        await command(check.command, p.root, {
          BCR_QA_URL: preview.url,
          BCR_QA_OUTPUT: directory,
          BCR_QA_INPUT: JSON.stringify(input),
          BCR_QA_SCENES: scenes ? JSON.stringify(scenes) : undefined,
          BCR_QA_PREVIOUS: previousReport ? join(p.root, previousReport.directory) : undefined,
        });
        checks.push({ id: check.id, status: 'passed', key });
      }
      if (scope.scenes) {
        const sceneCarried =
          previousReport &&
          previousReport.input.key === input.key &&
          previousReport.checks.some((entry) => entry.id === 'scene-equivalence');
        if (sceneCarried) {
          checks.push({
            id: 'scene-equivalence',
            status: 'passed',
            carriedFrom: previousReport.createdAt,
          });
        } else {
          await checkScenes(p, t, { directory: join(directory, 'scenes') });
          checks.push({ id: 'scene-equivalence', status: 'passed' });
        }
      }
      if (validationIdentity(p, t) !== key || targetIdentity(p, t).key !== input.key) {
        throw new Error('验收期间输入或检查程序变化');
      }
      const report: ValidationReport = {
        status: 'passed',
        key,
        input,
        directory: relative(p.root, directory),
        files: fileMap(directory, walk(directory)),
        checks,
        ...(scenes ? { scenes } : {}),
        createdAt: new Date().toISOString(),
      };
      atomicJSON(latestPath(p), report);
      return report;
    } finally {
      preview.stop();
    }
  });
}

/** Scene id → cache key and frame range, matching productionPlan's scene list. */
async function sceneMap(p: Project, t: Target) {
  const scope = targetScope(p, t);
  if (!scope.scenes) {
    return undefined;
  }
  const environment = {
    browser: (await browser(p)).identity,
    ffmpegVersion: (await command(['ffmpeg', '-version'], p.root, {}, true)).split('\n')[0],
    imageFormat: 'png',
    lossless: 'ffv1-bgr0-v2',
  };
  return Object.fromEntries(
    planScenes(p, t, environment).map((item) => [
      item.contract.id,
      { key: item.key, range: [item.contract.start, item.contract.end] as [number, number] },
    ]),
  );
}

export function freeze(p: Project, t: Target) {
  const status = assertValidation(p, t);
  const input = targetIdentity(p, t);
  const record = {
    input,
    validationKey: status.key,
    report: relative(p.root, latestPath(p)),
    createdAt: new Date().toISOString(),
    continuousHumanReview: 'pending',
  };
  atomicJSON(join(p.root, '.bcr/build/frozen.json'), record);
  return record;
}
