import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, {cwd:root,encoding:'utf8'}).trim();
const sha = name => git('rev-parse', '--verify', name + '^{commit}');
const ancestor = (base, tip) => git('merge-base', '--is-ancestor', base, tip);
const milestones = ['mvp','standard','enhanced','HEAD'].map(sha);
assert.equal(git('rev-list','--max-parents=0','HEAD'),milestones[0]);
for(let i=1;i<milestones.length;i++) ancestor(milestones[i-1],milestones[i]);

// Verify the original integration points by their actual parents. A clone can
// have remote-tracking branches only, or just main plus the reachable tags.
const merges = git('log','--first-parent','--merges','--format=%H %P %s','HEAD').split('\n');
const areas = ['metrics','canvas','motion','sampling','etw','detail','differential','acceptance','delivery','diagnostic'];
const contrast = ['detail-source', 'light-balance', 'traffic-balance', 'contrast-check'];
const baseline = sha('v1.0.0');
ancestor(milestones[2], baseline);
ancestor(baseline, 'HEAD');
const authors = new Set();
const contrastAuthors = new Set();
const forks = new Map();
for (const area of [...areas, ...contrast]) {
  const record = merges.find(line => line.includes(' merge(' + area + '):'));
  assert.ok(record, 'Missing integration for ' + area);
  const [merge, main, topic] = record.split(' ');
  const base = git('merge-base',main,topic);
  assert.notEqual(base,topic,'empty integration');
  ancestor(topic,'HEAD');
  const ref = ['refs/heads/agent/','refs/remotes/origin/agent/']
    .map(prefix => prefix + area).find(name => git('for-each-ref','--format=%(refname)',name) === name);
  if (ref) {
    ancestor(topic,ref);
    ancestor(ref,'HEAD');
  }
  const range = main + '..' + topic;
  const names = new Set(git('log','--format=%an',range).split('\n'));
  assert.equal(names.size,1,area + ' has mixed ownership');
  const [author] = names;
  if (contrast.includes(area)) {
    assert.equal(base, baseline, area + ' must fork from the pre-contrast release');
    assert.equal(git('rev-list', '--count', range), '1', area + ' must have one contribution');
    contrastAuthors.add(author);
  } else {
    authors.add(author);
  }
  forks.set(base,1+(forks.get(base) ?? 0));
  console.log([area, author, base.slice(0,7), topic.slice(0,7), merge.slice(0,7),
    git('rev-list','--count',range)].join(' | '));
}
assert.equal(authors.size,areas.length);
assert.equal(contrastAuthors.size,contrast.length);
assert.ok([...forks.values()].some(count => count > 1),'missing shared branch point');
console.log('PASS | one MVP root, ordered milestones and ten original branches plus four single-commit contrast branches');
