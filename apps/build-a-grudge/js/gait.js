// How a character moves: the studio's baked Bip001 clips, blended by speed (idle, walk, run) and by being in the
// air (jump). No DOM, so it can be tested in Node.
import * as THREE from "../vendor/three/three.module.min.js";

export const WALK_SPEED = 5, RUN_SPEED = 9;
export class Gait {
  constructor(model, clips) {
    this.mixer = new THREE.AnimationMixer(model);
    const act = (c, loop = true) => { const a = this.mixer.clipAction(c); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.enabled = true; a.setEffectiveWeight(0); a.play(); return a; };
    // the only baked forward run holds a rifle, so it lends its legs and body and the walk lends its swinging arms
    const ARM = /(Clavicle|UpperArm|Forearm|Hand)\.quaternion$/, part = (c, keep, name) => new THREE.AnimationClip(name, c.duration, c.tracks.filter((t) => keep(ARM.test(t.name))));
    this.idle = act(clips.idle); this.walk = act(clips.walk); this.jump = act(clips.jump, false);
    this.run = act(part(clips.run, (arm) => !arm, "run-body")); this.runArms = act(part(clips.walk, (arm) => arm, "run-arms"));
    this.runArms.timeScale = clips.walk.duration / clips.run.duration; // one arm swing per stride
    this.idle.setEffectiveWeight(1); this.g = 0; this.air = 0; this.mixer.update(Math.random() * 2); // folk don't step in unison
  }
  update(dt, speed, grounded) {
    const k = Math.min(1, dt * 9);
    this.g += (Math.min(1, speed / RUN_SPEED) - this.g) * k; // 0 idle, ~0.55 walk, 1 run
    // every take-off restarts the jump clip, even straight after a landing (Space held), when the blend is still airborne
    if (!grounded && this.grounded !== false) { this.jump.reset(); this.jump.time = 0.35; this.jump.play(); } // skip the crouch: the body is already up
    this.grounded = grounded;
    this.air += ((grounded ? 0 : 1) - this.air) * Math.min(1, dt * 12);
    const g = this.g, w = WALK_SPEED / RUN_SPEED;
    const idle = g < w ? 1 - g / w : 0, walk = g < w ? g / w : 1 - (g - w) / (1 - w), run = g < w ? 0 : (g - w) / (1 - w), land = 1 - this.air;
    this.idle.setEffectiveWeight(idle * land); this.walk.setEffectiveWeight(walk * land); this.run.setEffectiveWeight(run * land); this.runArms.setEffectiveWeight(run * land); this.jump.setEffectiveWeight(this.air);
    this.walk.timeScale = Math.min(1.5, Math.max(0.6, speed / WALK_SPEED));
    this.mixer.update(dt);
  }
}

