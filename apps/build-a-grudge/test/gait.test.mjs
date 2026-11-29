// How characters move between clips: speed blends idle, walk and run; every take-off plays the jump from its start.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "../vendor/three/three.module.min.js";
import { Gait } from "../js/gait.js";

const model = () => { const root = new THREE.Object3D(), bone = new THREE.Bone(); bone.name = "Bip001_L_Thigh"; root.add(bone); return root; };
const clip = (name, d = 1) => new THREE.AnimationClip(name, d, [new THREE.QuaternionKeyframeTrack("Bip001_L_Thigh.quaternion", [0, d], [0, 0, 0, 1, 0, 0.38, 0, 0.92])]);
const clips = () => ({ idle: clip("idle"), walk: clip("walk"), run: clip("run", 0.8), jump: clip("jump", 1.2) });

test("every take-off plays the jump from its start, even with Space held", () => {
  const g = new Gait(model(), clips()), dt = 1 / 60, starts = [];
  for (let hop = 0; hop < 4; hop++) {
    for (let i = 0; i < 50; i++) { g.update(dt, 0, false); if (i === 1) starts.push(g.jump.time); } // in the air
    g.update(dt, 0, true); // one grounded step, then straight back up
  }
  assert.equal(starts.length, 4);
  for (const t of starts) assert.ok(t < 0.4, `a hop started its clip at ${t.toFixed(2)} s, not near the start`);
});

test("speed blends idle, walk and run", () => {
  const g = new Gait(model(), clips());
  for (let i = 0; i < 120; i++) g.update(1 / 60, 0, true);
  assert.ok(g.idle.getEffectiveWeight() > 0.9);
  for (let i = 0; i < 120; i++) g.update(1 / 60, 9, true);
  assert.ok(g.run.getEffectiveWeight() > 0.9 && g.idle.getEffectiveWeight() < 0.05);
});
