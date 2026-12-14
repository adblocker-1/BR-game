// Zweigliedrige Beinkette im lokalen Koordinatensystem. Die Knöchel
// folgen der Bodenneigung, die Schrittrichtung kommt aus der Animation.
export function footPose(forward, down, thigh=0.47, shin=0.415) {
  const d = Math.min(thigh + shin - 0.0001, Math.max(Math.abs(thigh-shin)+0.0001, Math.hypot(forward, down)));
  const knee = -Math.acos((d*d - thigh*thigh - shin*shin)/(2*thigh*shin));
  const hip = Math.atan2(forward, down) - Math.atan2(shin*Math.sin(knee), thigh+shin*Math.cos(knee));
  return { hip, knee };
}

export function followSlope(model, heightAt, phase, gait, landing) {
  const {x,y,z} = model.root.position;
  const yaw = model.root.rotation.y, sin=Math.sin(yaw), cos=Math.cos(yaw);
  const surface = heightAt(x,z);
  if (Math.abs(y-surface)>0.12) return; // Kiste, Mobiliar oder Dach
  const forward = (heightAt(x-sin*0.25,z-cos*0.25)-heightAt(x+sin*0.25,z+cos*0.25))*2;
  const right = (heightAt(x+cos*0.25,z-sin*0.25)-heightAt(x-cos*0.25,z+sin*0.25))*2;
  const scale = model.body.scale.y;
  // Etwas Spielraum für das bergab stehende Bein.
  model.body.position.y -= (0.03+Math.min(0.055,Math.hypot(forward,right)*0.18))*(1-gait);
  model.legs.forEach(({hip,knee,ankle},i)=>{
    const swing = Math.max(0,i===0 ? phase : -phase);
    const weight = (1-landing)*(1-gait*Math.min(1, swing*3+0.28));
    const a=hip.rotation.x, b=knee.rotation.x;
    model.legs[i].preSlope={hip:a,knee:b,ankle:ankle.rotation.x};
    const stride=0.47*Math.sin(a)+0.415*Math.sin(a+b);
    const side=hip.position.x+0.87*Math.sin(hip.rotation.z);
    const rise=forward*stride + right*side;
    const down=hip.position.y + model.body.position.y/scale - 0.075 - rise;
    const pose=footPose(stride,down/Math.cos(hip.rotation.z));
    hip.rotation.x += (pose.hip-a)*weight;
    knee.rotation.x += (pose.knee-b)*weight;
    const tilt=Math.atan(forward)-hip.rotation.x-knee.rotation.x;
    ankle.rotation.x += (tilt-ankle.rotation.x)*weight;
    ankle.rotation.z += (Math.atan(right)-hip.rotation.z-ankle.rotation.z)*weight;
  });
}
