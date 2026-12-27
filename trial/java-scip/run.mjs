// scip-java 시험 스크립트(.scratch/language-expansion 티켓 07). 자동 시험이 아니라 로그를 읽는 용도예요.
// 쓰는 법: node run.mjs prefetch|index <저장소 밖 작업 폴더>
// PATH에 java·jar·javac(JDK 17 이상), mvn, gradle, git이 있어야 해요.
// prefetch는 네트워크를 써서 scip-java와 의존성을 받고, index는 네트워크 없이 색인해요.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '0.14.2';
const SHA256 = '6620a8f2af822ccfa23fbf8a852560edd05c3834dc8cf779ca507abce71586dc';
const ADD_EXPORTS = ['api', 'code', 'model', 'tree', 'util'].map(
  (p) => `--add-exports=jdk.compiler/com.sun.tools.javac.${p}=ALL-UNNAMED`,
);
const BLOCKED = ['http', 'https']
  .flatMap((s) => [`-D${s}.proxyHost=127.0.0.1`, `-D${s}.proxyPort=9`])
  .join(' ');

const win = process.platform === 'win32';
const here = path.dirname(fileURLToPath(import.meta.url));
const [phase, workArg] = process.argv.slice(2);
if (!['prefetch', 'index'].includes(phase) || !workArg) {
  console.error('usage: node run.mjs prefetch|index <workdir>');
  process.exit(2);
}
const work = path.resolve(workArg);
const slash = (p) => p.replaceAll('\\', '/');
const jar = path.join(work, 'scip-java.jar');
const m2 = path.join(work, 'm2');
const gradleHome = path.join(work, 'gradle-home');
const settings = path.join(work, 'settings.xml');
const results = [];

function run(cmd, args, { cwd = work, env = {}, tail = 25 } = {}) {
  const quote = (a) => (/[\s&|<>^()"]/.test(a) ? `"${a}"` : a);
  // Windows의 mvn·gradle은 .cmd/.bat라 셸을 거쳐야 떠요.
  const shell = win && (cmd === 'mvn' || cmd === 'gradle');
  console.log(`$ ${cmd} ${args.map(quote).join(' ')}`);
  const r = spawnSync(cmd, shell ? args.map(quote) : args, {
    cwd,
    shell,
    env: { ...process.env, ...env },
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ?? ''}`.trimEnd();
  console.log(out.split(/\r?\n/).slice(-tail).join('\n'));
  console.log(`-> exit ${r.status}`);
  return r.status === 0;
}

function project(name, tool) {
  const dir = path.join(work, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(here, 'src'), path.join(dir, 'src'), { recursive: true });
  fs.cpSync(path.join(here, tool), dir, { recursive: true });
  const git = (...a) =>
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...a], {
      cwd: dir,
    });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'init');
  return dir;
}

function changes(dir) {
  const r = spawnSync('git', ['status', '--porcelain', '--untracked-files=normal', '--ignored'], {
    cwd: dir,
    encoding: 'utf8',
  });
  const tracked = r.stdout.split('\n').filter((l) => l && !l.startsWith('??') && !l.startsWith('!!'));
  console.log(`git status:\n${r.stdout.trimEnd() || '(clean)'}`);
  return tracked.length === 0;
}

// index.scip(protobuf)에서 문서 경로와 정의 심볼만 읽어요.
function* fields(buf) {
  let i = 0;
  const varint = () => {
    let v = 0;
    let shift = 0;
    let b;
    do {
      b = buf[i++];
      v += (b & 0x7f) * 2 ** shift;
      shift += 7;
    } while (b & 0x80);
    return v;
  };
  while (i < buf.length) {
    const tag = varint();
    if ((tag & 7) === 2) {
      const len = varint();
      yield [tag >>> 3, buf.subarray(i, (i += len))];
    } else if ((tag & 7) === 0) {
      yield [tag >>> 3, varint()];
    } else {
      throw new Error(`wire type ${tag & 7}`);
    }
  }
}

// SCIP 색인은 protobuf라 조각(shard)들은 이어 붙이기만 해도 색인 하나로 읽혀요.
function shards(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.scip')).sort().map((f) => fs.readFileSync(path.join(dir, f)));
}

function summarize(buf) {
  if (!buf.length) return 'no index';
  const docs = [];
  const symbols = [];
  for (const [n, doc] of fields(buf)) {
    if (n !== 2) continue;
    for (const [m, v] of fields(doc)) {
      if (m === 1) docs.push(v.toString());
      if (m === 3) {
        for (const [k, s] of fields(v)) if (k === 1 && !s.toString().startsWith('local ')) symbols.push(s.toString());
      }
    }
  }
  docs.sort();
  symbols.sort();
  console.log(`documents: ${JSON.stringify(docs)}`);
  console.log(symbols.map((s) => `  ${s}`).join('\n'));
  const hash = createHash('sha256').update(symbols.join('\n')).digest('hex').slice(0, 12);
  return `${docs.length} docs, ${symbols.length} symbols, hash ${hash}`;
}

function record(label, ok, dir, out, targetroot) {
  const clean = changes(dir);
  results.push(`${label}: exit ${ok ? 'ok' : 'FAIL'}, tracked ${clean ? 'unchanged' : 'CHANGED'}, ${summarize(fs.existsSync(out) ? fs.readFileSync(out) : Buffer.alloc(0))}`);
  if (targetroot) {
    console.log('--- shards ---');
    results.push(`${label} (shards, not aggregated): ${summarize(Buffer.concat(shards(targetroot)))}`);
  }
}

const mavenArgs = (repo) => ['-B', '-s', settings, `-Dmaven.repo.local=${repo}`];
const gradleArgs = (home) => ['--no-daemon', '-g', home];

// scip-java에 맡기는 방식: `scip-java index -- <빌드 명령>`.
function auto(label, name, tool, home, env) {
  console.log(`\n=== ${label} ===`);
  const dir = project(name, tool);
  const out = path.join(work, `${name}.scip`);
  fs.rmSync(out, { force: true });
  const build =
    tool === 'maven'
      ? ['--offline', ...mavenArgs(home), 'clean', 'verify', '-DskipTests']
      : ['--offline', '-g', home, 'clean', 'scipPrintDependencies', 'scipCompileAll'];
  const ok = run('java', ['-jar', jar, 'index', '--output', out, '--', ...build], { cwd: dir, env, tail: 40 });
  record(label, ok, dir, out);
}

// 직접 띄우는 방식: 빌드는 우리가 돌리고 scip-java는 aggregate만 써요(Windows에서 필요해요).
// link를 주면 빈칸 없는 링크(Windows는 junction)를 거쳐 빌드해요.
function manual(label, name, tool, env, link) {
  console.log(`\n=== ${label} ===`);
  let dir = project(name, tool);
  if (link) {
    const to = path.join(work, link);
    fs.rmSync(to, { recursive: true, force: true });
    fs.symlinkSync(dir, to, 'junction');
    dir = to;
  }
  const out = path.join(work, `${link ?? name}.scip`);
  const tmp = path.join(work, `${link ?? name}-tmp`);
  fs.rmSync(out, { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp);
  run('jar', ['xf', jar, 'scip-plugin.jar', 'gradle-plugin.jar'], { cwd: tmp });
  const plugin = slash(path.join(tmp, 'scip-plugin.jar'));
  const targetroot = slash(path.join(tmp, 'targetroot'));
  let ok;
  if (tool === 'maven') {
    const javaOpts = [
      `-Dscip.errorpath=${slash(tmp)}/errorpath.txt`,
      `-Dscip.pluginpath=${plugin}`,
      `-Dscip.sourceroot=${slash(dir)}`,
      `-Dscip.targetroot=${targetroot}`,
      `-Dscip.output=${slash(tmp)}/javac-options`,
      `-Dscip.old-output=${targetroot}/javacopts.txt`,
    ].map((a) => `"${a}"`);
    const inject = `java ${javaOpts.join(' ')} -classpath "${plugin}" org.scip_code.scip_java.javac.InjectScipOptions`;
    const javac = `javac ${ADD_EXPORTS.map((a) => `-J${a}`).join(' ')} "@${slash(tmp)}/javac-options"`;
    const wrapper = path.join(tmp, win ? 'javac.cmd' : 'javac.sh');
    fs.writeFileSync(
      wrapper,
      win ? `@echo off\r\n${inject} %*\r\n${javac}\r\n` : `#!/bin/sh\nset -e\n${inject} "$@"\n${javac}\n`,
      { mode: 0o755 },
    );
    fs.mkdirSync(targetroot, { recursive: true });
    ok = run(
      'mvn',
      [
        '--offline',
        ...mavenArgs(m2),
        '-Dmaven.compiler.useIncrementalCompilation=false',
        '-Dmaven.compiler.compilerId=javac',
        `-Dmaven.compiler.executable=${wrapper}`,
        '-Dmaven.compiler.fork=true',
        'clean',
        'verify',
        '-DskipTests',
      ],
      { cwd: dir, env, tail: 30 },
    );
  } else {
    const init = path.join(tmp, 'init.gradle');
    fs.writeFileSync(
      init,
      `initscript { dependencies { classpath(files("${slash(tmp)}/gradle-plugin.jar")) } }
allprojects {
  project.ext["scipTarget"] = "${targetroot}"
  project.ext["javacPluginJar"] = "${plugin}"
  project.ext["dependenciesOut"] = "${targetroot}/dependencies.txt"
  apply plugin: org.scip_code.scip_java.gradle.ScipGradlePlugin
}
`,
    );
    ok = run(
      'gradle',
      ['--offline', ...gradleArgs(gradleHome), '--init-script', init, 'clean', 'scipPrintDependencies', 'scipCompileAll', '--no-configuration-cache'],
      { cwd: dir, env, tail: 30 },
    );
  }
  if (ok) ok = run('java', ['-jar', jar, 'aggregate', '--output', out, targetroot], { cwd: dir });
  record(label, ok, dir, out, targetroot);
}

fs.mkdirSync(work, { recursive: true });
// Maven은 JVM의 프록시 속성을 따르지 않아서, 색인할 때는 settings.xml로도 막아요.
const proxy = (id) => `<proxy><id>${id}</id><active>true</active><protocol>${id}</protocol><host>127.0.0.1</host><port>9</port></proxy>`;
fs.writeFileSync(
  settings,
  phase === 'index' ? `<settings><proxies>${proxy('https')}${proxy('http')}</proxies></settings>\n` : '<settings/>\n',
);
run('java', ['-version']);
run('mvn', ['-version'], { tail: 8 });
run('gradle', ['--version'], { tail: 12 });

if (phase === 'prefetch') {
  if (!fs.existsSync(jar)) {
    const url = `https://github.com/scip-code/scip-java/releases/download/v${VERSION}/scip-java-v${VERSION}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    fs.writeFileSync(jar, Buffer.from(await res.arrayBuffer()));
  }
  const sum = createHash('sha256').update(fs.readFileSync(jar)).digest('hex');
  if (sum !== SHA256) throw new Error(`sha256 mismatch: ${sum}`);
  // 평소 빌드를 한 번 돌리면 색인에 필요한 것이 다 받아지는지 봐요.
  const ok1 = run('mvn', [...mavenArgs(m2), 'clean', 'verify', '-DskipTests'], { cwd: project('pre-maven', 'maven') });
  const ok2 = run('gradle', [...gradleArgs(gradleHome), 'testClasses'], { cwd: project('pre-gradle', 'gradle') });
  if (!ok1 || !ok2) process.exit(1);
} else {
  const env = { JAVA_TOOL_OPTIONS: BLOCKED };
  const empty = (n) => {
    const d = path.join(work, n);
    fs.rmSync(d, { recursive: true, force: true });
    return d;
  };
  // 의존성이 없을 때 무엇이라고 하는지
  console.log('\n=== empty cache, offline ===');
  run('mvn', ['--offline', ...mavenArgs(empty('m2-empty')), 'clean', 'verify'], { cwd: project('empty-maven', 'maven'), env });
  run('gradle', ['--offline', ...gradleArgs(empty('gradle-empty')), 'compileJava'], {
    cwd: project('empty-gradle', 'gradle'),
    env,
  });

  // 프록시 차단이 실제로 막는지: --offline 없이 빈 저장소로 돌리면 실패해야 해요.
  console.log('\n=== blocked network control (must fail) ===');
  run('mvn', [...mavenArgs(empty('m2-blocked')), 'clean'], { cwd: project('blocked-maven', 'maven'), env });
  run('gradle', [...gradleArgs(empty('gradle-blocked')), 'compileJava'], { cwd: project('blocked-gradle', 'gradle'), env });

  auto('auto maven', 'auto-maven', 'maven', m2, env);
  auto('auto gradle', 'auto-gradle', 'gradle', gradleHome, env);
  auto('auto maven, path with space', 'auto maven space', 'maven', m2, env);
  auto('auto gradle, path with space', 'auto gradle space', 'gradle', gradleHome, env);
  manual('manual maven', 'manual-maven', 'maven', env);
  manual('manual gradle', 'manual-gradle', 'gradle', env);
  manual('manual maven, path with space', 'manual maven space', 'maven', env);
  manual('manual gradle, path with space', 'manual gradle space', 'gradle', env);
  manual('manual maven, space path through link', 'linked maven space', 'maven', env, 'link-maven');
  manual('manual gradle, space path through link', 'linked gradle space', 'gradle', env, 'link-gradle');

  console.log(`\n=== summary (${process.platform}) ===\n${results.join('\n')}`);
}
