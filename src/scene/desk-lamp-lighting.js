import { deskBulb2900K } from './light-colors.js';

export function setDeskLampPowered(lamp, on) {
  lamp.light.intensity = on ? lamp.lightIntensity ?? 75 : 0;
  let intensity = lamp.light.intensity;
  for (const extra of lamp.extraLights ?? []) {
    extra.light.intensity = on ? extra.intensity : 0;
    intensity += extra.light.intensity;
  }
  setGlow(lamp.bulb, lamp.bulbLighting ?? {}, on);
  for (const extra of lamp.bulbs ?? []) setGlow(extra.material, extra, on);
  return intensity;
}

function setGlow(material, glow, on) {
  material.color.set(on ? glow.onColor ?? deskBulb2900K : glow.offColor ?? '#77716b');
  material.emissiveIntensity = on ? glow.onIntensity ?? 1.5 : 0;
}
