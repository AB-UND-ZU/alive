import { captureSound, soundSessions } from "./events";
import type { TypedEntity } from "../../engine/entities";
import type { World } from "../../engine/ecs";
import { getSoundSource } from "./spatial";
import { Consumable, Stackable } from "../../engine/components/item";
import { NpcType } from "../../engine/components/npc";
import { UnitStats } from "../../engine/components/stats";
import {
  createSoundBuffer,
  getAudioTime,
  isPlaying,
  SoundBuffer,
} from "./resumable";
import { Params, waveforms } from "jsfxr";
import { createRng } from "../math/rng";
import { random } from "../math/std";
import { synthesizeSound } from "./synthesis";
import { loadMusic, musicLayerCount } from "../music/player";
import { synthesizeSounds } from "./loading";

export const npcVariants: Partial<Record<NpcType, SoundVariant<"slide">>> = {
  golem: 1,
  wormBoss: 1,
  orb: 1,
  goldOrb: 1,
  prism: 2,
  goldPrism: 2,
  eye: 3,
  goldEye: 3,
  fairy: 18,
  chick: 18,
  hen: 18,
  rooster: 18,
};

export const pickupOptions: Partial<
  Record<
    Stackable | Consumable | keyof UnitStats,
    { intensity: number; variant: SoundVariant<"pickup"> }
  >
> = {
  // stats
  hp: { variant: 4, intensity: 6 },
  mp: { variant: 2, intensity: 6 },
  maxHp: { variant: 4, intensity: 8 },
  maxMp: { variant: 2, intensity: 8 },

  // consume
  key: { variant: 6, intensity: 2 },
  potion: { variant: 3, intensity: 2 },

  // stackable
  ore: { variant: 1, intensity: 1 },
  stick: { variant: 1, intensity: 2 },
  leaf: { variant: 1, intensity: 3 },
  apple: { variant: 5, intensity: 1 },
  shroom: { variant: 5, intensity: 2 },
  berry: { variant: 5, intensity: 3 },
  flower: { variant: 5, intensity: 4 },
  banana: { variant: 5, intensity: 5 },
  coconut: { variant: 5, intensity: 6 },
  fruit: { variant: 7, intensity: 2 },
  herb: { variant: 7, intensity: 3 },
  sapling: { variant: 7, intensity: 4 },
  crystal: { variant: 10, intensity: 2 },
  mineral: { variant: 10, intensity: 3 },
  coin: { variant: 13, intensity: 4 },
};

// a few seeds give each sound its random character while keeping them
// few enough to be synthesized ahead of their first use
const seeds = [0, 1, 2, 3] as const;
type Seed = (typeof seeds)[number];

let rng = createRng(0);
const frnd = (range: number) => rng() * range;

type SoundOptions = {
  delay?: number;
  intensity?: number;
  variant?: number;
  seed?: number;
  notes?: number;
  spacing?: number;
  pattern?: boolean[];
};

export type SfxOptions<P extends SoundPreset> = SoundOptions & {
  actor?: TypedEntity;
  range?: number;
  offset?: number;
  volume?: number;
  variant?: SoundVariant<P>;
  seed?: Seed;
};

class Presets extends Params {
  move(options: SoundOptions) {
    const intensity = (options.intensity || 350) / 1000;
    const variant = options.variant || 1;
    this.sound_vol = (1 / 128) * variant ** 0.2;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = intensity - 0.08;
    this.p_env_sustain = 0.1 * variant - 0.05;
    this.p_env_punch = 0.7 - 0.2 * variant;
    this.p_env_decay = intensity / 5 + 0.2;
    this.p_base_freq = 0.3 / variant + frnd(0.1);
    this.p_freq_limit = 0;
    this.p_freq_ramp = Math.pow(frnd(1) + 1, 3) * variant;
    this.p_freq_dramp = Math.pow(frnd(1) - 1, 9) * variant;
    return this;
  }

  slide(options: SoundOptions) {
    const variant = options.variant || 1;
    this.wave_type = waveforms.SQUARE;
    this.sound_vol = ((1 / 8) * (10 - Math.sqrt(variant))) / 7;
    this.p_env_attack = 0.02;
    this.p_env_sustain = 0.2;
    this.p_env_decay = 0.1 + frnd(0.1) * variant;
    this.p_env_punch = 0.5;
    this.p_base_freq = frnd(0.01) + 0.07 + 0.03 * variant;
    this.p_duty = frnd(0.05) + 0.05;
    this.p_duty_ramp = frnd(0.01) + 0.01;
    this.p_vib_strength = 0.3 + frnd(0.1);
    this.p_vib_speed = 0.1;
    this.p_lpf_freq = 0.1 + frnd(0.1);
    this.p_lpf_ramp = -0.2;
    this.p_lpf_resonance = 0.2;
    this.p_hpf_freq = frnd(0.1) + 0.4;
    this.p_hpf_ramp = frnd(0.1) - 0.4;
    return this;
  }

  hit(options: SoundOptions) {
    const intensity = Math.min(((options.intensity || 1) + 4) ** 0.7 - 2, 5);
    const variant = options.variant || 1;
    this.sound_vol = Math.sqrt(intensity) / 56;
    this.wave_type = waveforms.NOISE;
    this.p_base_freq = 1.5 - frnd(0.2) * intensity ** 2;
    this.p_freq_ramp = -0.5 - frnd(0.2) * (intensity / 2);
    this.p_env_attack = 0;
    this.p_env_punch = 0.975;
    this.p_env_sustain = 0.1 * intensity + frnd(0.1);
    this.p_env_decay = 0.1 + frnd(0.1);
    this.p_lpf_freq = (variant + 1) / 3;
    this.p_lpf_resonance = 0.5;
    return this;
  }

  magic(options: SoundOptions) {
    const intensity = Math.min(((options.intensity || 1) + 4) ** 0.7 - 2, 5);
    this.sound_vol = Math.sqrt(intensity) / 32;
    this.wave_type = waveforms.NOISE;
    this.p_base_freq = 0.6 + frnd(0.1);
    this.p_freq_limit = frnd(0.1);
    this.p_freq_ramp = -0.3 - frnd(0.05);
    this.p_env_attack = 0.05;
    this.p_env_sustain = 0.2 * Math.sqrt(intensity) + frnd(0.05);
    this.p_env_decay = 0.3 + frnd(0.1);
    this.p_env_punch = 0.7 + frnd(0.2);
    this.p_hpf_freq = 0.7 + frnd(0.1);
    this.p_hpf_ramp = frnd(0.1) - 0.5;

    return this;
  }

  pickup(options: SoundOptions) {
    const variant = options.variant || 5;
    const intensity = options.intensity || -5;
    this.sound_vol = 1 / 32;
    this.wave_type = waveforms.SAWTOOTH;
    this.p_base_freq = 0.4 + variant / 48 + frnd(0.01);
    this.p_env_attack = 0;
    this.p_env_sustain = 0.2 + frnd(0.05);
    this.p_env_decay = 0.3 + frnd(0.05);
    this.p_env_punch = 0.3 + frnd(0.05);
    this.p_arp_speed = 0.4 + frnd(0.05);
    this.p_arp_mod = 0.25 + intensity / 12 + frnd(0.01);
    return this;
  }

  xp(options: SoundOptions) {
    this.sound_vol = 1 / 32;
    this.wave_type = waveforms.SAWTOOTH;
    this.p_base_freq = 1.1 + frnd(0.2);
    this.p_env_attack = 0;
    this.p_env_sustain = 0.1 + frnd(0.1);
    this.p_env_decay = 0.1 + frnd(0.1);
    this.p_env_punch = 0.5 + frnd(0.1);
    return this;
  }

  die(options: SoundOptions) {
    const variant = options.variant || 1;
    const intensity = (5 + (options.intensity || 1)) ** 0.3 - 1;
    this.sound_vol = 1 / 16;
    this.wave_type = waveforms.SQUARE;
    this.p_base_freq = 0.4 / variant + frnd(0.02);
    this.p_freq_limit = this.p_base_freq - 0.2;
    this.p_freq_ramp = -0.175 / Math.sqrt(intensity) - frnd(0.01);
    this.p_env_punch = 0.8 / variant + frnd(0.1);
    this.p_env_attack = 0.2 / variant;
    this.p_env_sustain = (intensity * 0.2) / variant;
    this.p_env_decay =
      (Math.sqrt(intensity) * 0.5) / variant + frnd(0.3) / variant;
    this.p_hpf_freq = 0.2 + frnd(0.2);
    this.p_lpf_freq = 0.5 + frnd(0.2);
    this.p_vib_strength = 0.05 + frnd(0.05);
    this.p_vib_speed = 0.4 + frnd(0.1);

    return this;
  }

  bubble(options: SoundOptions) {
    const variant = options.variant || 1;
    this.wave_type = waveforms.SINE;
    this.sound_vol = (1 / 48) * variant ** 2;
    this.p_env_attack = (frnd(0.2) + 0.2) / variant;
    this.p_env_sustain = 0.1 / variant;
    this.p_env_decay = 0.2 / variant;
    this.p_base_freq = 0.15 * variant ** 0.5 + frnd(0.05);
    this.p_freq_ramp = 0.25 * variant ** 0.1;
    this.p_freq_dramp = -0.16 * variant ** 0.3;
    if (frnd(1) < 0.5 && variant === 1) {
      this.p_env_decay = 0.4;
      this.p_freq_ramp = 0.286;
      this.p_freq_dramp = -0.07;
      this.p_repeat_speed = frnd(0.05) + 0.15;
      this.p_arp_mod = frnd(0.3) - 0.7;
      this.p_arp_speed = frnd(0.3) + 0.4;
    }
    this.p_lpf_freq = 0.15 + frnd(0.05);
    this.p_lpf_ramp = -0.1;
    this.p_hpf_freq = 0.25;
    this.p_hpf_ramp = -1;
  }

  sail(options: SoundOptions) {
    this.wave_type = waveforms.NOISE;
    this.sound_vol = 1 / 56;
    this.p_env_attack = 0.5;
    this.p_env_sustain = 0.15;
    this.p_env_decay = 0.6 + frnd(0.02);
    this.p_base_freq = 0.6 + frnd(0.02);
    this.p_lpf_freq = 0.21 + frnd(0.01);
    this.p_hpf_freq = 0.025;
    return this;
  }

  extinguish() {
    this.wave_type = waveforms.NOISE;
    this.sound_vol = 1 / 44;
    this.p_base_freq = 0.74;
    this.p_env_attack = 0.075;
    this.p_env_sustain = 0.15;
    this.p_env_decay = 0.78;
    this.p_hpf_freq = 0.43;
    this.p_lpf_freq = 0.60;
    this.p_lpf_ramp = -0.012;
    return this;
  }

  fountain(options: SoundOptions) {
    this.wave_type = waveforms.SINE;
    this.sound_vol = 1 / 105;
    this.p_base_freq = options.variant === 2 ? 0.3318 : 0.286772;
    this.p_env_attack = 0.36;
    this.p_env_sustain = 0.5;
    this.p_env_decay = 0.46;
    return this;
  }

  countdown(options: SoundOptions) {
    const go = options.variant === 2;
    this.wave_type = waveforms.SQUARE;
    this.sound_vol = 1 / 64;
    this.p_lpf_freq = 0.23;
    this.p_base_freq = go ? 0.47 : 0.3318;
    this.p_env_attack = 0.045;
    this.p_env_sustain = go ? 0.23 : 0.14;
    this.p_env_decay = 0.13;
    return this;
  }

  tornado(options: SoundOptions) {
    const rising = options.variant !== 2;
    this.wave_type = waveforms.NOISE;
    this.sound_vol = 1 / 52;
    this.p_env_attack = 0.52 + frnd(0.12);
    this.p_env_sustain = 0.28 + frnd(0.08);
    this.p_env_decay = 0.83 + frnd(0.09);
    this.p_base_freq = (rising ? 0.16 : 0.22) + frnd(0.03);
    this.p_freq_ramp = (rising ? 1 : -1) * (0.065 + frnd(0.01));
    this.p_lpf_freq = (rising ? 0.09 : 0.14) + frnd(0.012);
    this.p_lpf_ramp = rising ? 0.012 : -0.012;
    this.p_lpf_resonance = 0.62;
    this.p_hpf_freq = 0.025;
    return this;
  }

  tumbleweed() {
    this.wave_type = waveforms.NOISE;
    this.sound_vol = 1 / 160;
    this.p_base_freq = 0.56 + frnd(0.06);
    this.p_env_attack = 0.25;
    this.p_env_sustain = 0.16;
    this.p_env_decay = 0.39;
    this.p_hpf_freq = 0.16;
    this.p_lpf_freq = 0.26 + frnd(0.02);
    this.p_lpf_ramp = -0.02;
    return this;
  }

  rain() {
    this.sound_vol = (1 / 128) * Math.SQRT1_2;
    this.wave_type = waveforms.NOISE;
    this.p_base_freq = 0.6 + frnd(0.1);
    this.p_freq_limit = frnd(0.3);
    this.p_freq_ramp = -0.05 - frnd(0.05);
    this.p_env_attack = 0.7 + frnd(0.2);
    this.p_env_sustain = 0.6 + frnd(0.3);
    this.p_env_decay = 0.3 + frnd(0.4);
    this.p_hpf_freq = 0.8 + frnd(0.1);
    this.p_hpf_ramp = frnd(0.1) - 0.6;
    this.p_lpf_freq = 1;
    this.p_lpf_resonance = 0.6;

    return this;
  }

  beam(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = (variant / 128) ** 0.5 / 6;
    this.wave_type = waveforms.SINE;
    this.p_env_attack = 0.6;
    this.p_env_sustain = 0.7;
    this.p_env_decay = 0.7;
    this.p_base_freq = 0.35 + frnd(0.05);
    this.p_freq_ramp = -0.2 - frnd(0.05);
    this.p_freq_dramp = -0.1;
    this.p_vib_strength = -0.15;
    this.p_vib_speed = 0.9;
    this.p_arp_mod = 0.7 + frnd(0.05);
    this.p_arp_speed = 0.5;
    this.p_repeat_speed = 0.6 / variant ** 0.8 - 0.1;
    // Keep the filter closed enough to soften each pitch sweep's restart.
    this.p_lpf_freq = 0.21;
    this.p_lpf_resonance = 0;
    this.p_hpf_freq = 0.3 + frnd(0.1);
    this.p_hpf_ramp = -0.07;

    return this;
  }

  wave(options: SoundOptions) {
    const intensity = options.intensity || 1;
    this.sound_vol = 1 / 4;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0.5;
    this.p_env_sustain = 0.2;
    this.p_env_decay = 0.9 * intensity;
    this.p_base_freq = 0.05 + frnd(0.02);
    this.p_freq_ramp = 0.15 + frnd(0.1);
    this.p_freq_dramp = -0.0025;
    this.p_vib_strength = 0.1 + frnd(0.1);
    this.p_vib_speed = 0.175 + frnd(0.05);
    this.p_arp_mod = -0.15 + frnd(0.05);
    this.p_arp_speed = 0.3 + frnd(0.2);
    this.p_repeat_speed = 0.35;
    this.p_lpf_freq = 0.09;
    this.p_lpf_ramp = 0.05;
    this.p_lpf_resonance = 0.2;
    this.p_hpf_freq = 0.7;
    this.p_hpf_ramp = -0.01;

    return this;
  }

  slash(options: SoundOptions) {
    this.sound_vol = 1 / 32;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0.4;
    this.p_env_sustain = 0.2;
    this.p_env_punch = 0;
    this.p_env_decay = 0.35;
    this.p_base_freq = 0.4 + frnd(0.1);
    this.p_freq_limit = 0;
    this.p_freq_ramp = 0.07;
    this.p_freq_dramp = -0.2;
    this.p_vib_strength = -0.8;
    this.p_vib_speed = 0;
    this.p_arp_mod = -1;
    this.p_arp_speed = 1;
    this.p_lpf_freq = 0.75 + frnd(0.05);
    this.p_lpf_ramp = 0.015;
    this.p_lpf_resonance = 0.25;
    this.p_hpf_freq = 0.4 + frnd(0.1);
    this.p_hpf_ramp = -0.4 - frnd(0.1);

    return this;
  }

  talk(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = variant / 32;
    this.wave_type = waveforms.SAWTOOTH;

    this.p_env_attack = 0.2 / variant - frnd(0.2);
    this.p_env_sustain = 0.5 * variant + frnd(0.4);
    this.p_env_punch = 0.2 * variant + frnd(0.5);
    this.p_env_decay = 0.3 * variant + frnd(0.6);
    this.p_base_freq = 0.25 / variant + frnd(0.2);
    this.p_freq_limit = 0.1 / variant;
    this.p_freq_ramp = frnd(0.05) - 0.1 * variant;
    this.p_freq_dramp = 0.1 * variant + frnd(0.05);
    this.p_vib_strength = 0.4 + frnd(0.3) * variant;
    this.p_vib_speed = 0.05 + frnd(0.2) * variant;
    this.p_arp_mod = 0.5 - frnd(1) / variant;
    this.p_arp_speed = 0.05 + frnd(0.5) * variant;
    this.p_duty = 0.5 + frnd(0.5);
    this.p_duty_ramp = frnd(0.8) - 0.2;
    this.p_repeat_speed = 0.1 + frnd(0.4) / variant;
    this.p_lpf_freq = 0.25;
    this.p_lpf_ramp = -0.25;
    this.p_lpf_resonance = 0.85;
    this.p_hpf_freq = 0.75;
    this.p_hpf_ramp = -0.1;

    return this;
  }

  fire(options: SoundOptions) {
    this.wave_type = waveforms.NOISE;
    this.sound_vol = 2.7;

    this.p_env_attack = 0.5;
    this.p_env_sustain = 0.2;
    this.p_env_punch = 0;
    this.p_env_decay = 0.8;
    this.p_base_freq = 0.1 + frnd(0.2);
    this.p_freq_limit = 0;
    this.p_freq_ramp = -frnd(0.75);
    this.p_freq_dramp = -0.35;
    this.p_vib_strength = 0.3;
    this.p_vib_speed = 0.54;
    this.p_arp_mod = -0.45;
    this.p_arp_speed = 1;
    this.p_duty = 0.04;
    this.p_duty_ramp = 0.09;
    this.p_repeat_speed = 0;
    this.p_pha_offset = -0.13;
    this.p_pha_ramp = 0.013;
    this.p_lpf_freq = 0.075;
    this.p_lpf_ramp = -0.4;
    this.p_lpf_resonance = 0.15;
    this.p_hpf_freq = 0.5;
    this.p_hpf_ramp = -0.35;

    return this;
  }

  crackle(options: SoundOptions) {
    this.wave_type = waveforms.NOISE;
    const intensity = options.intensity || 1;
    this.sound_vol = 1 / 16 / intensity;

    this.p_env_sustain = 0.05 + frnd(0.05);
    this.p_env_punch = 0.5 + frnd(0.5);
    this.p_env_decay = 0.05 + frnd(0.05);
    this.p_base_freq = 0.4 + frnd(0.4);
    this.p_freq_limit = 0.05;
    this.p_freq_ramp = 0.1 + frnd(0.1);
    this.p_freq_dramp = -0.349;
    this.p_vib_strength = 0.85;
    this.p_vib_speed = 0.35;
    this.p_arp_mod = -0.8;
    this.p_arp_speed = 0.85;
    this.p_pha_offset = frnd(0.5) - 0.25;
    this.p_pha_ramp = 0.3 + frnd(0.3);
    this.p_lpf_freq = 0.7;
    this.p_lpf_ramp = 0.45;
    this.p_lpf_resonance = 0.4;
    this.p_hpf_freq = 0.75;
    this.p_hpf_ramp = -0.5;

    return this;
  }

  // abilities
  danger(options: SoundOptions) {
    const variant = options.variant || 1;
    const intensity = options.intensity || 1;
    // Keep longer charge alerts below the short enemy warnings.
    this.sound_vol = intensity === 2 ? 1 / 22 : 1 / 16;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0.035;
    this.p_env_sustain = intensity === 2 ? 0.3 : 0.12;
    this.p_env_punch = 0.05;
    this.p_env_decay = intensity === 2 ? 0.25 : 0.1;
    this.p_base_freq = 0.42 + 0.01 * ((variant - 1) % 24) + frnd(0.002);
    this.p_vib_strength = intensity === 2 ? 0.4 : 0.3;
    this.p_vib_speed = intensity === 2 ? 0.7 : 0.9;
    this.p_duty = [0.3, 0.6, 0][Math.floor((variant - 1) / 24) % 3];
    this.p_lpf_freq = 0.6;

    return this;
  }

  arrow(options: SoundOptions) {
    const variant = options.variant || 1;
    this.p_env_attack = 0;

    if (variant === 1) {
      // bow string twang
      this.sound_vol = 1 / 28;
      this.wave_type = waveforms.SQUARE;
      this.p_env_sustain = 0.04;
      this.p_env_punch = 0.5;
      this.p_env_decay = 0.28 + frnd(0.01);
      this.p_base_freq = 0.3 + frnd(0.005);
      this.p_freq_ramp = -0.3;
      this.p_duty = 0.3;
      this.p_vib_strength = 0.2;
      this.p_vib_speed = 0.7;
      this.p_lpf_freq = 0.45;
    } else if (variant === 2) {
      // bounce off
      this.sound_vol = 1 / 24;
      this.wave_type = waveforms.NOISE;
      this.p_env_sustain = 0.02;
      this.p_env_punch = 1;
      this.p_env_decay = 0.12 + frnd(0.005);
      this.p_base_freq = 0.8;
      this.p_lpf_freq = 0.3 + frnd(0.01);
      this.p_lpf_resonance = 0.7;
      this.p_hpf_freq = 0.2;
    } else if (variant === 3) {
      // hit like a spell but with a sharp attack
      this.sound_vol = 1 / 15;
      this.wave_type = waveforms.NOISE;
      this.p_env_sustain = 0.1;
      this.p_env_punch = 1;
      this.p_env_decay = 0.28 + frnd(0.02);
      this.p_base_freq = 0.6 + frnd(0.05);
      this.p_freq_ramp = -0.3;
      this.p_hpf_freq = 0.6;
      this.p_hpf_ramp = -0.4;
    } else {
      // dropping on the floor
      this.sound_vol = 1 / 20;
      this.wave_type = waveforms.NOISE;
      this.p_env_sustain = 0.02;
      this.p_env_punch = 1;
      this.p_env_decay = 0.16 + frnd(0.01);
      this.p_base_freq = 0.5;
      this.p_lpf_freq = 0.22 + frnd(0.01);
      this.p_lpf_resonance = 0.6;
      this.p_hpf_freq = 0.05;
    }

    return this;
  }

  spear(options: SoundOptions) {
    this.sound_vol = 1 / 40;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0.08;
    this.p_env_sustain = 0.1;
    this.p_env_decay = 0.2 + frnd(0.01);
    this.p_base_freq = 0.5 + frnd(0.02);
    this.p_freq_ramp = 0.25;
    this.p_lpf_freq = 0.5;
    this.p_hpf_freq = 0.3;

    return this;
  }

  disc(options: SoundOptions) {
    this.sound_vol = 1 / 96;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0.1;
    this.p_env_sustain = 0.2;
    this.p_env_decay = 0.25;
    // detuned so batches of discs beat against each other
    this.p_base_freq = 0.3 + frnd(0.03);
    this.p_vib_strength = 0.1;
    this.p_vib_speed = 0.4;
    this.p_lpf_freq = 0.2;

    return this;
  }

  homing() {
    this.sound_vol = 1 / 140;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0.02;
    this.p_env_sustain = 0.08;
    this.p_env_decay = 0.11;
    this.p_base_freq = 0.51;
    this.p_freq_ramp = 0;
    this.p_duty = 0.35;
    this.p_lpf_freq = 0.32;

    return this;
  }

  bolt(options: SoundOptions) {
    this.sound_vol = 1 / 40;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.05;
    this.p_env_decay = 0.16 + frnd(0.01);
    this.p_base_freq = 0.7 + frnd(0.01);
    this.p_freq_ramp = -0.4;
    this.p_duty = 0.4;
    this.p_lpf_freq = 0.45;

    return this;
  }

  blast(options: SoundOptions) {
    this.sound_vol = 1 / 24;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0.2;
    this.p_env_sustain = 0.2;
    this.p_env_decay = 0.3 + frnd(0.02);
    this.p_base_freq = 0.1 + frnd(0.01);
    this.p_freq_ramp = 0.15;
    this.p_lpf_freq = 0.3;
    this.p_lpf_resonance = 0.3;

    return this;
  }

  trap(options: SoundOptions) {
    const variant = options.variant || 1;
    const intensity = options.intensity || 1;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_punch = 1;

    if (intensity === 1) {
      // set mechanism, small crackles slowly fading
      this.sound_vol = (1 / 72) * 0.8 ** (variant - 1);
      this.p_env_sustain = 0.01;
      this.p_env_decay = 0.04 + frnd(0.02);
      this.p_base_freq = 0.7 + frnd(0.2);
      this.p_lpf_freq = 0.5;
      this.p_lpf_resonance = 0.4;
      this.p_hpf_freq = 0.4;
    } else if (variant === 1) {
      // steel jaws clank shut
      this.sound_vol = 1 / 32;
      this.p_env_sustain = 0.03;
      this.p_env_decay = 0.32 + frnd(0.01);
      this.p_base_freq = 0.9;
      this.p_freq_ramp = -0.05;
      this.p_lpf_freq = 0.3 + frnd(0.005);
      this.p_lpf_resonance = 0.9;
      this.p_hpf_freq = 0.15;
    } else {
      // crunch of the bite
      this.sound_vol = 1 / 16;
      this.p_env_sustain = 0.04;
      this.p_env_decay = 0.2 + frnd(0.01);
      this.p_base_freq = 0.25;
      this.p_freq_ramp = -0.1;
      this.p_lpf_freq = 0.2;
      this.p_lpf_resonance = 0.5;
    }

    return this;
  }

  dash(options: SoundOptions) {
    const variant = options.variant || 1;
    const intensity = options.intensity || 500;

    if (variant === 1) {
      // rising charge while dash arrows show
      this.sound_vol = 1 / 56;
      this.wave_type = waveforms.SQUARE;
      this.p_env_attack = 0.05;
      this.p_env_sustain = Math.sqrt((intensity * 44.1) / 100000);
      this.p_env_decay = 0.05;
      this.p_base_freq = 0.3 + frnd(0.005);
      this.p_freq_ramp = 0.1;
      this.p_vib_strength = 0.3;
      this.p_vib_speed = 0.6;
      this.p_duty = 0.7;
      this.p_lpf_freq = 0.35;
    } else {
      // whoosh on teleport
      this.sound_vol = 1 / 32;
      this.wave_type = waveforms.NOISE;
      this.p_env_attack = 0.12;
      this.p_env_sustain = 0.05;
      this.p_env_decay = 0.25 + frnd(0.01);
      this.p_base_freq = 0.3 + frnd(0.02);
      this.p_lpf_freq = 0.3;
      this.p_lpf_ramp = 0.1;
      this.p_hpf_freq = 0.2;
    }

    return this;
  }

  zap(options: SoundOptions) {
    const variant = options.variant || 1;
    this.p_env_attack = 0;

    if (variant === 1) {
      // charge up
      this.sound_vol = 1 / 64;
      this.wave_type = waveforms.SQUARE;
      this.p_env_sustain = 0.2;
      this.p_env_decay = 0.15;
      this.p_base_freq = 0.6 + frnd(0.005);
      this.p_freq_ramp = 0.2;
      this.p_vib_strength = 0.6;
      this.p_vib_speed = 0.9;
      this.p_repeat_speed = 0.7;
      this.p_duty = 0.7;
      this.p_lpf_freq = 0.55;
      this.p_hpf_freq = 0.3;
    } else if (variant === 2) {
      // lightning crack
      this.sound_vol = 1 / 24;
      this.wave_type = waveforms.NOISE;
      this.p_env_sustain = 0.05;
      this.p_env_punch = 1;
      this.p_env_decay = 0.15 + frnd(0.01);
      this.p_base_freq = 0.9;
      this.p_freq_ramp = -0.2;
      this.p_vib_strength = 0.5;
      this.p_vib_speed = 0.9;
      this.p_hpf_freq = 0.2;
    } else {
      // faint buzz while charged
      this.sound_vol = 1 / 110;
      this.wave_type = waveforms.SQUARE;
      this.p_env_sustain = 0.06;
      this.p_env_decay = 0.1 + frnd(0.005);
      this.p_base_freq = 0.3 + frnd(0.005);
      this.p_freq_ramp = 0.15;
      this.p_vib_strength = 0.5;
      this.p_vib_speed = 0.95;
      this.p_repeat_speed = 0.75;
      this.p_duty = 0.8;
      this.p_lpf_freq = 0.5;
      this.p_hpf_freq = 0.2;
    }

    return this;
  }

  spark(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = 1 / 40;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.01;
    this.p_env_punch = 1;
    this.p_env_decay = 0.06 + frnd(0.01);
    this.p_base_freq = 0.9 + frnd(0.1);
    this.p_freq_ramp = -0.3;
    this.p_vib_strength = 0.6;
    this.p_vib_speed = 0.9;
    this.p_hpf_freq = 0.45 + 0.02 * (variant % 4);

    return this;
  }

  block(options: SoundOptions) {
    const variant = options.variant || 1;

    if (variant === 1) {
      // shield up
      this.sound_vol = 1 / 32;
      this.wave_type = waveforms.SINE;
      this.p_env_attack = 0.1;
      this.p_env_sustain = 0.1;
      this.p_env_decay = 0.2;
      this.p_base_freq = 0.3 + frnd(0.002);
      this.p_freq_ramp = 0.15;
    } else if (variant === 2) {
      // hit bouncing off the bubble
      this.sound_vol = 1 / 28;
      this.wave_type = waveforms.SINE;
      this.p_env_attack = 0;
      this.p_env_sustain = 0.12;
      this.p_env_punch = 0.4;
      this.p_env_decay = 0.3 + frnd(0.01);
      this.p_base_freq = 0.26 + frnd(0.002);
      this.p_freq_ramp = 0.3;
      this.p_freq_dramp = -0.1;
      this.p_vib_strength = 0.15;
      this.p_vib_speed = 0.3;
    } else if (variant === 3) {
      // shield breaks
      this.sound_vol = 1 / 28;
      this.wave_type = waveforms.NOISE;
      this.p_env_attack = 0;
      this.p_env_sustain = 0.04;
      this.p_env_punch = 1;
      this.p_env_decay = 0.25 + frnd(0.01);
      this.p_base_freq = 0.7;
      this.p_freq_ramp = -0.1;
      this.p_lpf_freq = 0.5;
      this.p_hpf_freq = 0.2;
    } else {
      // faint hum while shielded
      this.sound_vol = 1 / 128;
      this.wave_type = waveforms.SINE;
      this.p_env_attack = 0.05;
      this.p_env_sustain = 0.06;
      this.p_env_decay = 0.12;
      this.p_base_freq = 0.33 + frnd(0.002);
      this.p_vib_strength = 0.1;
      this.p_vib_speed = 0.4;
    }

    return this;
  }

  totem(options: SoundOptions) {
    const variant = options.variant || 1;
    this.wave_type = waveforms.SINE;

    if (variant === 1) {
      // warm rise from D4 to F♯4 on summon
      this.sound_vol = 1 / 40;
      this.p_env_attack = 0.06;
      this.p_env_sustain = 0.12;
      this.p_env_punch = 0.2;
      this.p_env_decay = 0.5 + frnd(0.01);
      this.p_base_freq = 0.286772;
      this.p_arp_mod = 0.478771;
      this.p_arp_speed = 0.6;
      this.p_vib_strength = 0.04;
      this.p_vib_speed = 0.3;
    } else {
      // Let the quiet tail overlap the next pulse of the same note.
      this.sound_vol = 0.9 / 40;
      this.p_env_attack = 0.26;
      this.p_env_sustain = 0.32;
      this.p_env_decay = 0.66;
      this.p_base_freq = 0.286772;
    }

    return this;
  }

  // tools
  tool(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = variant === 1 ? 1 / 56 : 1 / 64;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.01;
    this.p_env_punch = 1;
    this.p_env_decay = 0.08 + frnd(0.005);
    this.p_base_freq = 0.9;
    this.p_lpf_freq = (variant === 1 ? 0.4 : 0.3) + frnd(0.01);
    this.p_lpf_resonance = 0.7;
    this.p_hpf_freq = 0.3;

    return this;
  }

  harvest(options: SoundOptions) {
    const variant = options.variant || 1;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_punch = 1;

    if (variant === 1) {
      // axe into wood
      this.sound_vol = 1 / 18;
      this.p_env_sustain = 0.01;
      this.p_env_decay = 0.12 + frnd(0.01);
      this.p_base_freq = 0.25 + frnd(0.02);
      this.p_lpf_freq = 0.1 + frnd(0.005);
      this.p_lpf_resonance = 0.55;
      this.p_hpf_freq = 0.02;
    } else if (variant === 2) {
      // pickaxe on stone
      this.sound_vol = 1 / 24;
      this.p_env_attack = 0.04;
      this.p_env_sustain = 0.04;
      this.p_env_punch = 0.4;
      this.p_env_decay = 0.2 + frnd(0.01);
      this.p_base_freq = 0.12 + frnd(0.02);
      this.p_freq_ramp = -0.05;
      this.p_vib_strength = 0.3;
      this.p_vib_speed = 0.7;
      this.p_lpf_freq = 0.25;
      this.p_lpf_resonance = 0.15;
      this.p_hpf_freq = 0.03;
    } else if (variant === 3) {
      // hammer on construction
      this.sound_vol = 1 / 36;
      this.p_env_sustain = 0.02;
      this.p_env_decay = 0.1 + frnd(0.01);
      this.p_base_freq = 0.6;
      this.p_lpf_freq = 0.25 + frnd(0.01);
      this.p_lpf_resonance = 0.65;
      this.p_hpf_freq = 0.1;
    } else {
      // felled or broken, a soft round blop
      this.sound_vol = 1 / 32;
      this.wave_type = waveforms.SINE;
      this.p_env_sustain = 0.05;
      this.p_env_punch = 0.5;
      this.p_env_decay = 0.14 + frnd(0.01);
      this.p_base_freq = 0.3 + frnd(0.005);
      this.p_freq_ramp = 0.25;
    }

    return this;
  }

  dig(options: SoundOptions) {
    this.sound_vol = 1 / 28;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0.03;
    this.p_env_sustain = 0.05;
    this.p_env_decay = 0.18 + frnd(0.01);
    this.p_base_freq = 0.15 + frnd(0.01);
    this.p_freq_ramp = 0.05;
    this.p_lpf_freq = 0.3;
    this.p_hpf_freq = 0.08;

    return this;
  }

  fish(options: SoundOptions) {
    const variant = options.variant || 1;
    this.p_env_attack = 0;

    if (variant === 1) {
      // toss line
      this.sound_vol = 1 / 48;
      this.wave_type = waveforms.NOISE;
      this.p_env_attack = 0.03;
      this.p_env_sustain = 0.1;
      this.p_env_decay = 0.2 + frnd(0.01);
      this.p_base_freq = 0.5;
      this.p_freq_ramp = 0.2;
      this.p_lpf_freq = 0.5;
      this.p_hpf_freq = 0.3;
    } else if (variant === 2) {
      // bait plops into water
      this.sound_vol = 1 / 28;
      this.wave_type = waveforms.SINE;
      this.p_env_sustain = 0.06;
      this.p_env_decay = 0.15 + frnd(0.01);
      this.p_base_freq = 0.35 + frnd(0.005);
      this.p_freq_ramp = -0.35;
    } else if (variant === 3 || variant === 4) {
      // bite, then tug before escaping
      this.sound_vol = 1 / 40;
      this.wave_type = waveforms.SINE;
      this.p_env_sustain = 0.04;
      this.p_env_punch = 0.5;
      this.p_env_decay = 0.12 + frnd(0.005);
      this.p_base_freq = (variant === 3 ? 0.5 : 0.42) + frnd(0.002);
    } else {
      // catch splash
      this.sound_vol = 1 / 32;
      this.wave_type = waveforms.NOISE;
      this.p_env_sustain = 0.05;
      this.p_env_punch = 0.6;
      this.p_env_decay = 0.25 + frnd(0.01);
      this.p_base_freq = 0.6;
      this.p_freq_ramp = -0.15;
      this.p_lpf_freq = 0.6;
      this.p_hpf_freq = 0.2;
    }

    return this;
  }

  escape(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = (1 / 36) * 0.6 ** (variant - 1);
    this.wave_type = waveforms.SINE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.05;
    this.p_env_decay = 0.15 + frnd(0.01);
    this.p_base_freq = 0.3 - 0.01 * variant + frnd(0.002);
    this.p_freq_ramp = -0.3;

    return this;
  }

  build(options: SoundOptions) {
    const variant = options.variant || 1;
    const intensity = options.intensity || 1;
    this.p_env_attack = 0;

    if (intensity === 2) {
      // construction complete, rising like equip
      this.sound_vol = 1 / 48;
      this.wave_type = waveforms.SQUARE;
      this.p_env_sustain = 0.06;
      this.p_env_punch = 0.4;
      this.p_env_decay = variant === 3 ? 0.26 : 0.12;
      // A4, E5, A5
      this.p_base_freq = [0.3485, 0.4285, 0.5015][variant - 1] + frnd(0.002);
      this.p_duty = 0.25;
      this.p_lpf_freq = 0.5;
      this.p_hpf_freq = 0.1;
    } else if (variant === 1) {
      // plot placed: low wooden thud
      this.sound_vol = 1 / 24;
      this.wave_type = waveforms.NOISE;
      this.p_env_sustain = 0.02;
      this.p_env_punch = 1;
      this.p_env_decay = 0.16 + frnd(0.01);
      this.p_base_freq = 0.4;
      this.p_lpf_freq = 0.14;
      this.p_lpf_resonance = 0.6;
      this.p_hpf_freq = 0.03;
    } else if (variant === 2 || variant === 3) {
      // two hammer taps on the stakes
      this.sound_vol = variant === 2 ? 1 / 40 : 1 / 44;
      this.wave_type = waveforms.SINE;
      this.p_env_sustain = 0.01;
      this.p_env_punch = 0.6;
      this.p_env_decay = 0.08 + frnd(0.005);
      this.p_base_freq = (variant === 2 ? 0.5 : 0.46) + frnd(0.005);
      this.p_freq_ramp = -0.2;
    } else {
      // dirt settling
      this.sound_vol = 1 / 48;
      this.wave_type = waveforms.NOISE;
      this.p_env_attack = 0.03;
      this.p_env_sustain = 0.03;
      this.p_env_decay = 0.14 + frnd(0.01);
      this.p_base_freq = 0.2 + frnd(0.01);
      this.p_lpf_freq = 0.3;
      this.p_hpf_freq = 0.1;
    }

    return this;
  }

  // ui
  select(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = 1 / 32;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0.02;
    this.p_env_sustain = 0.05;
    this.p_env_decay = 0.1 + frnd(0.01);
    this.p_base_freq = 0.32 + 0.03 * variant + frnd(0.002);
    this.p_lpf_freq = 0.2;

    return this;
  }

  tab(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = 1 / 48;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.1;
    this.p_env_punch = 0.2;
    this.p_env_decay = 0.12 + frnd(0.01);
    this.p_base_freq = 0.383 + frnd(0.002);
    this.p_arp_mod = variant === 1 ? 0.5 : -0.18;
    this.p_arp_speed = 0.75;
    this.p_duty = 0.25;
    this.p_lpf_freq = 0.45;
    this.p_hpf_freq = 0.1;

    return this;
  }

  prompt(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = 1 / 64;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.06;
    this.p_env_punch = 0.2;
    this.p_env_decay = 0.1 + frnd(0.005);
    this.p_base_freq = [0.41, 0.45][variant - 1] + frnd(0.002);
    this.p_duty = 0.8;
    this.p_lpf_freq = 0.4;

    return this;
  }

  open(options: SoundOptions) {
    const intensity = options.intensity || 120;
    this.sound_vol = 1 / 48;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0.03;
    this.p_env_sustain = Math.sqrt((intensity * 44.1) / 100000);
    this.p_env_decay = 0.08;
    this.p_base_freq = 0.2 + frnd(0.002);
    this.p_freq_ramp = 0.08;
    this.p_lpf_freq = 0.19;

    return this;
  }

  close(options: SoundOptions) {
    this.sound_vol = 1 / 56;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0.02;
    this.p_env_sustain = 0.2;
    this.p_env_decay = 0.1;
    this.p_base_freq = 0.21 + frnd(0.002);
    this.p_freq_ramp = -0.15;
    this.p_lpf_freq = 0.19;

    return this;
  }

  confirm(options: SoundOptions) {
    this.sound_vol = 1 / 48;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.17;
    this.p_env_punch = 0.3;
    this.p_env_decay = 0.18 + frnd(0.01);
    this.p_base_freq = 0.3805 + frnd(0.002);
    this.p_arp_mod = 0.595;
    this.p_arp_speed = 0.7;
    this.p_duty = 0.3;
    this.p_lpf_freq = 0.5;
    this.p_hpf_freq = 0.1;

    return this;
  }

  back(options: SoundOptions) {
    this.sound_vol = 1 / 56;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.17;
    this.p_env_punch = 0.3;
    this.p_env_decay = 0.18 + frnd(0.01);
    this.p_base_freq = 0.4735 + frnd(0.002);
    this.p_arp_mod = -0.215;
    this.p_arp_speed = 0.7;
    this.p_duty = 0.3;
    this.p_lpf_freq = 0.5;
    this.p_hpf_freq = 0.1;

    return this;
  }

  deny(options: SoundOptions) {
    this.sound_vol = 1 / 40;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.16;
    this.p_env_punch = 0.15;
    this.p_env_decay = 0.15;
    this.p_base_freq = 0.2605 + frnd(0.002);
    this.p_freq_ramp = -0.15;
    this.p_vib_strength = 0.08;
    this.p_vib_speed = 0.35;
    this.p_lpf_freq = 0.4;
    this.p_hpf_freq = 0.05;

    return this;
  }

  type(options: SoundOptions) {
    const variant = options.variant || 1;
    const intensity = options.intensity || 1;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_punch = 1;

    if (variant === 1) {
      // switch click
      this.sound_vol = 1 / 96;
      this.p_env_sustain = 0.01;
      this.p_env_decay = 0.05 + frnd(0.005);
      this.p_base_freq = 1;
      this.p_lpf_freq = 0.45 + frnd(0.01);
      this.p_lpf_resonance = 0.5;
      this.p_hpf_freq = 0.4;
    } else {
      // key bottoming out
      this.sound_vol = 1 / 56;
      this.p_env_sustain = 0.02;
      this.p_env_decay = 0.1 + 0.02 * (intensity - 1) + frnd(0.01);
      this.p_base_freq = 0.6;
      this.p_lpf_freq = 0.235 - 0.01 * (intensity - 1) + frnd(0.006);
      this.p_lpf_resonance = 0.6;
      this.p_hpf_freq = 0.08;
    }

    return this;
  }

  text(options: SoundOptions) {
    this.sound_vol = 1 / 64;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.05;
    this.p_env_decay = 0.06;
    this.p_base_freq = 0.45 + frnd(0.002);
    this.p_duty = 0.8;
    this.p_lpf_freq = 0.5;

    return this;
  }

  equip(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = 1 / 48;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.06;
    this.p_env_punch = 0.4;
    this.p_env_decay = variant === 4 ? 0.24 : 0.12;
    this.p_base_freq =
      [0.3485, 0.3985, 0.4285, 0.5015][variant - 1] + frnd(0.002);
    this.p_duty = 0.25;
    this.p_lpf_freq = 0.5;
    this.p_hpf_freq = 0.1;

    return this;
  }

  ace(options: SoundOptions) {
    return this.equip({ variant: options.variant === 2 ? 4 : 1 });
  }

  anvil(options: SoundOptions) {
    this.sound_vol = 1 / 48;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.03;
    this.p_env_punch = 0.9;
    this.p_env_decay = 0.18 + frnd(0.01);
    this.p_base_freq = 0.6 + frnd(0.03);
    this.p_freq_ramp = -0.1;
    this.p_lpf_freq = 0.24 + frnd(0.006);
    this.p_lpf_resonance = 0.7;
    this.p_hpf_freq = 0.2;

    return this;
  }

  cling(options: SoundOptions) {
    this.sound_vol = 1 / 40;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.02;
    this.p_env_punch = 0.8;
    this.p_env_decay = 0.5 + frnd(0.02);
    this.p_base_freq = 0.792 + frnd(0.004);
    this.p_duty = 0.45;
    this.p_vib_strength = 0.04;
    this.p_vib_speed = 0.85;
    this.p_pha_offset = 0.07;
    this.p_pha_ramp = 0.02;
    this.p_lpf_freq = 0.55;
    this.p_lpf_resonance = 0.5;
    this.p_hpf_freq = 0.35;

    return this;
  }

  unlock(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = 1 / 96;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.02;
    this.p_env_punch = 0.8;
    this.p_env_decay = 0.1 + frnd(0.01);
    this.p_base_freq = 0.55 + frnd(0.02);
    this.p_lpf_freq = 0.26 + 0.04 * variant + frnd(0.004);
    this.p_lpf_resonance = 0.7;
    this.p_hpf_freq = 0.25;

    return this;
  }

  door(options: SoundOptions) {
    this.sound_vol = 1 / 40;
    this.wave_type = waveforms.SQUARE;
    this.p_env_attack = 0.02;
    this.p_env_sustain = 0.18;
    this.p_env_punch = 0.1;
    this.p_env_decay = 0.25 + frnd(0.01);
    this.p_base_freq = 0.183 + frnd(0.002);
    this.p_freq_ramp = 0.12;
    this.p_duty = 0.3;
    this.p_vib_strength = 0.15;
    this.p_vib_speed = 0.35;
    this.p_lpf_freq = 0.28;
    this.p_hpf_freq = 0.05;

    return this;
  }

  lever(options: SoundOptions) {
    const intensity = options.intensity || 1;
    this.sound_vol = 1 / 48;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0;
    this.p_env_sustain = 0.012;
    this.p_env_punch = 1;
    this.p_env_decay = 0.075 + frnd(0.004);
    this.p_base_freq = 1;
    this.p_lpf_freq = 0.42 - 0.04 * (intensity - 1) + frnd(0.004);
    this.p_lpf_resonance = 0.55;
    this.p_hpf_freq = 0.35;

    return this;
  }

  snow(options: SoundOptions) {
    this.sound_vol = 1 / 40;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0.03;
    this.p_env_sustain = 0.06;
    this.p_env_decay = 0.16 + frnd(0.01);
    this.p_base_freq = 0.14 + frnd(0.01);
    this.p_freq_ramp = -0.05;
    this.p_lpf_freq = 0.4;
    this.p_hpf_freq = 0.15;

    return this;
  }

  push(options: SoundOptions) {
    this.sound_vol = 1 / 26;
    this.wave_type = waveforms.NOISE;
    this.p_env_attack = 0.18;
    this.p_env_sustain = 0.2;
    this.p_env_decay = 0.26 + frnd(0.01);
    this.p_base_freq = 0.5 + frnd(0.01);
    this.p_lpf_freq = 0.2;
    this.p_hpf_freq = 0.05;

    return this;
  }

  progress(options: SoundOptions) {
    const intensity = options.intensity || 1020;
    this.sound_vol = 1 / 96;
    this.wave_type = waveforms.NOISE;
    // reverse noise riser swelling and opening up until the first ring
    this.p_env_attack = Math.sqrt((intensity * 0.92 * 44.1) / 100000);
    this.p_env_sustain = Math.sqrt((intensity * 0.05 * 44.1) / 100000);
    this.p_env_decay = 0.04;
    this.p_base_freq = 0.3;
    this.p_freq_ramp = 0.08;
    this.p_lpf_freq = 0.1;
    this.p_lpf_ramp = 0.3;
    this.p_hpf_freq = 0.05;

    return this;
  }

  level(options: SoundOptions) {
    const variant = options.variant || 1;
    this.sound_vol = 1 / 36;
    this.wave_type = waveforms.SAWTOOTH;
    this.p_duty = 0.9;
    this.p_env_attack = 0.02;
    this.p_env_sustain = 0.05;
    this.p_env_punch = 0.15;
    this.p_env_decay = 0.75 + frnd(0.01);
    // D3 to D4 in Hijaz, then rise through D chord tones to D5.
    this.p_base_freq = [
      0.2015419, 0.2075908, 0.2267969, 0.2335699, 0.247706, 0.255081,
      0.2704753, 0.2867722, 0.3222944, 0.3517336, 0.3838148, 0.4067882,
    ][Math.min(variant, 12) - 1];
    this.p_lpf_freq = 0.6;
    this.p_hpf_freq = 0.05;

    return this;
  }
}

export const soundPresets = Object.getOwnPropertyNames(
  Presets.prototype
).filter((name) => name !== "constructor") as SoundPreset[];

const range = (count: number) =>
  Array.from({ length: count }, (_, index) => index + 1);

// variants the game plays, including notes of melodies
const soundVariants = {
  move: [1, 2, 3],
  slide: [1, 2, 3, 18],
  hit: [1, 2],
  magic: [],
  pickup: [1, 2, 3, 4, 5, 6, 7, 10, 13],
  xp: [],
  die: [1, 2],
  bubble: [1, 2],
  sail: [],
  rain: [2],
  extinguish: [],
  fountain: [1, 2],
  countdown: [1, 2],
  tumbleweed: [],
  tornado: [1, 2],
  beam: [3],
  wave: [],
  slash: [],
  talk: [0.5, 1, 2],
  fire: [],
  crackle: [],
  danger: range(72),
  arrow: [1, 2, 3, 4],
  spear: [],
  disc: [],
  homing: [],
  bolt: [],
  blast: [],
  trap: range(8),
  dash: [1, 2],
  zap: [1, 2, 3],
  spark: range(4),
  block: [1, 2, 3, 4],
  totem: [2],
  tool: [1, 2],
  harvest: [1, 2, 3, 4],
  dig: [],
  fish: [1, 2, 3, 4, 6],
  escape: range(4),
  build: range(4),
  select: [1, 2],
  tab: [1, 2],
  prompt: [1, 2],
  open: [],
  close: [],
  confirm: [],
  back: [],
  deny: [],
  type: [1, 2],
  text: [],
  equip: range(4),
  ace: [1, 2],
  anvil: [],
  cling: [],
  unlock: [1, 2],
  door: [],
  lever: [],
  snow: [],
  push: [],
  progress: [],
  level: range(12),
} as const;

export type SoundPreset = Exclude<keyof Presets, keyof Params>;

// every preset needs to list its variants
const presetVariants: Record<SoundPreset, readonly number[]> = soundVariants;

type SoundVariant<P extends SoundPreset> = (typeof soundVariants)[P][number];

const sampleRate = 44100;

const createParams = (preset: SoundPreset, options: SoundOptions) => {
  const params = new Presets();
  rng = createRng(options.seed || 0);
  params[preset](options);
  params.sample_rate = sampleRate;
  return params;
};

// jsfxr scales every sample by this factor of the sound volume
const getGain = (params: Params) => Math.exp(params.sound_vol) - 1;

// sounds only differing in volume share one synthesized buffer
const sounds = new Map<string, { sound: SoundBuffer; gain: number }>();

const getSoundKey = (params: Params) =>
  JSON.stringify({ ...params, sound_vol: 0 });

const getSound = (params: Params) => {
  const key = getSoundKey(params);
  let cached = sounds.get(key);

  if (!cached) {
    const samples = synthesizeSound(params);
    cached = {
      sound: createSoundBuffer(samples, params.sample_rate),
      gain: getGain(params),
    };
    sounds.set(key, cached);
  }

  return cached;
};

// Only Playwright builds record playback requests in the current page or iframe.
const soundStub =
  process.env.REACT_APP_STUB_SOUND === "true" && typeof window !== "undefined"
    ? (window.soundStub ??= { played: [] })
    : undefined;

let loading: Promise<void> | undefined;
type SoundProgress = (current: number, total: number) => void;
const listeners = new Set<SoundProgress>();
let prepared = 0;
let total = 0;
const reportPrepared = (count: number) => {
  if (prepared === count && count !== 0) return;
  prepared = count;
  listeners.forEach((listener) => listener(count, total));
};

export const loadSounds = (
  intensities: Partial<Record<SoundPreset, number[]>> = {},
  progress?: SoundProgress
) => {
  if (soundStub && !soundStub.loadCatalog) return Promise.resolve();
  if (progress) {
    if (total) progress(prepared, total);
    if (!loading || prepared < total) listeners.add(progress);
  }
  if (loading) return loading;
  loading = (async () => {
    const catalog = new Map<string, Params>();
    for (const preset of soundPresets) {
      const presetIntensities = [undefined, ...(intensities[preset] || [])];
      for (const variant of [undefined, ...presetVariants[preset]]) {
        for (const intensity of presetIntensities) {
          for (const seed of seeds) {
            const params = createParams(preset, { variant, seed, intensity });
            const key = getSoundKey(params);
            if (getGain(params) > 0 && !sounds.has(key) && !catalog.has(key)) {
              catalog.set(key, params);
            }
          }
        }
      }
    }
    const pending = [...catalog.values()];
    let effectsPrepared = 0;
    let musicPrepared = 0;
    total = pending.length + musicLayerCount();
    reportPrepared(0);
    const [samples] = await Promise.all([
      pending.length
        ? synthesizeSounds(pending, (count) => {
            effectsPrepared = Math.max(effectsPrepared, count);
            reportPrepared(effectsPrepared + musicPrepared);
          }).then((result) => {
            effectsPrepared = pending.length;
            reportPrepared(effectsPrepared + musicPrepared);
            return result;
          })
        : [],
      loadMusic((count) => {
        musicPrepared = count;
        reportPrepared(effectsPrepared + musicPrepared);
      }),
    ]);
    pending.forEach((params, index) => {
      const key = getSoundKey(params);
      if (!sounds.has(key)) {
        sounds.set(key, {
          sound: createSoundBuffer(samples[index], params.sample_rate),
          gain: getGain(params),
        });
      }
    });
    reportPrepared(total);
  })().finally(() => listeners.clear());
  return loading;
};

export const play = <P extends SoundPreset>(
  world: World | undefined,
  origin: TypedEntity | undefined,
  preset: P,
  playback: SfxOptions<P> = {},
  signal = world && soundSessions.get(world)
) => {
  if (captureSound(world, origin, preset, playback)) return true;
  const {
    actor = origin,
    range,
    delay: baseDelay = 0,
    offset = 0,
    volume = 1,
    notes = preset === "ace" ? 2 : 1,
    spacing = preset === "ace" ? 45 : 0,
    pattern,
    ...options
  } = playback;
  if (!isPlaying()) return false;
  const source =
    world && origin && getSoundSource(world, origin, preset, range);
  if (origin && !source) return false;
  if (soundStub) {
    soundStub.played.push(preset);
    return true;
  }

  const delay =
    baseDelay + (source && actor !== source.player ? 50 * Math.random() ** 2 : 0);
  const cents = preset === "level" || preset === "fountain" || preset === "totem"
    ? 0 : random(-3, 3) * 5;
  const playbackRate = 2 ** (cents / 1200);

  for (let note = 1; note <= notes; note += 1) {
    // leave out rests, e.g. empty chars
    if (pattern && !pattern[note - 1]) continue;

    const params = createParams(preset, {
      ...options,
      variant: notes > 1 ? note : options.variant,
      seed: options.seed ?? seeds[random(0, seeds.length - 1)],
    });
    const gain = getGain(params);
    if (gain === 0) continue;

    // schedule notes on the audio clock to keep them in sequence when frames lag
    const cached = getSound(params);
    cached.sound.play(
      getAudioTime(delay + (note - 1) * spacing),
      (gain / cached.gain) * volume,
      source,
      playbackRate,
      offset / 1000,
      signal
    );
  }
  return true;
};
