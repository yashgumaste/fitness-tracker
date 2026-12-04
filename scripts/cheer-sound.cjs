// The celebration sound (step goal, records): a short brass fanfare, bells and a burst of applause, made from
// numbers so there's no sound file to license. The same function plays in the app (native.js gets its source at
// build time) and becomes the notification sound (scripts/patch-android.cjs writes it to res/raw/lm_cheer.wav).
// It must stay self-contained: it's copied into the app as text.
function cheerSound(sr){
  const dur=2.8,n=Math.floor(sr*dur),out=new Float32Array(n);
  let seed=20261204;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  // brass-like note: a few harmonics (brighter as it swells), a soft attack, a little vibrato once it's held
  const note=(f,t0,len,amp,bright)=>{
    const a=Math.floor(t0*sr),b=Math.min(n,Math.floor((t0+len)*sr));let ph=0;
    for(let i=a;i<b;i++){const t=(i-a)/sr,rel=(b-i)/sr;
      const env=Math.min(1,t/0.025)*Math.min(1,rel/0.18)*(0.85+0.15*Math.min(1,t/0.2));
      const vib=1+0.005*Math.sin(2*Math.PI*5.6*t)*Math.min(1,Math.max(0,t-0.15)/0.3);
      ph+=2*Math.PI*f*vib/sr;let s=0,g=1;
      for(let h=1;h<=7;h++){s+=Math.sin(ph*h)*g/h;g*=bright;}
      out[i]+=amp*env*s;}};
  // ta-da: G4 C5 E5, then a held C major chord
  [[392,0,0.12],[523.25,0.12,0.12],[659.25,0.24,0.14]].forEach(([f,t,l])=>note(f,t,l+0.05,0.2,0.8));
  [523.25,659.25,783.99,1046.5].forEach(f=>note(f,0.4,1.55,0.12,0.72));
  // bells rising over the chord
  [[1567.98,0.4],[2093,0.58],[2637,0.76],[3135.96,0.94]].forEach(([f,t])=>{const a=Math.floor(t*sr),b=Math.min(n,a+Math.floor(sr*1.1));
    for(let i=a;i<b;i++){const x=(i-a)/sr;out[i]+=0.06*Math.exp(-x*4.5)*(Math.sin(2*Math.PI*f*x)+0.35*Math.sin(2*Math.PI*f*2.76*x));}});
  // applause: lots of short, filtered noise bursts (claps), thickening then thinning out
  for(let k=0;k<150;k++){
    const t0=0.35+Math.pow(rnd(),0.8)*2.2,a=Math.floor(t0*sr),len=Math.floor(sr*(0.006+rnd()*0.01)),tone=0.25+rnd()*0.35;
    const level=0.09*(0.5+rnd()*0.5)*Math.min(1,(t0-0.35)/0.35+0.3)*Math.min(1,(dur-t0)/0.8);
    let lp=0,prev=0;
    for(let i=a;i<Math.min(n,a+len*6);i++){const x=(i-a)/len,w=rnd()*2-1;lp+=(w-lp)*tone;const hp=lp-prev;prev=lp;
      out[i]+=level*Math.exp(-x*1.6)*hp*4;}}
  // even it out, fade the tail
  let pk=0;for(let i=0;i<n;i++)pk=Math.max(pk,Math.abs(out[i]));
  const g=pk>0?0.8/pk:1,fade=Math.floor(sr*0.25);
  for(let i=0;i<n;i++)out[i]*=g*(i>n-fade?(n-i)/fade:1);
  return out;
}
// 16-bit mono WAV
function wav(sr){const s=cheerSound(sr),buf=Buffer.alloc(44+s.length*2);
  buf.write('RIFF',0);buf.writeUInt32LE(36+s.length*2,4);buf.write('WAVE',8);buf.write('fmt ',12);buf.writeUInt32LE(16,16);
  buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22);buf.writeUInt32LE(sr,24);buf.writeUInt32LE(sr*2,28);buf.writeUInt16LE(2,32);buf.writeUInt16LE(16,34);
  buf.write('data',36);buf.writeUInt32LE(s.length*2,40);
  for(let i=0;i<s.length;i++)buf.writeInt16LE(Math.max(-32767,Math.min(32767,Math.round(s[i]*32767))),44+i*2);
  return buf;}
module.exports={cheerSound,wav};
