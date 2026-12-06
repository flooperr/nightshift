import { clamp, MAX_SPEED, UNLOCKED_SPEED } from './driving.js';

// One 720° cycle with six evenly spaced firings and small differences in pulse
// strength. The two waveforms model low exhaust pressure and sharper intake pulses.
function firingWave(ctx, weights, harmonics, width) {
  const real=new Float32Array(harmonics+1), imag=new Float32Array(harmonics+1);
  for(let order=1;order<=harmonics;order++) {
    const magnitude=(1-Math.exp(-order*.48))/(1+(order*width)**2);
    for(let cylinder=0;cylinder<6;cylinder++) {
      const phase=2*Math.PI*order*(cylinder/6+.019);
      real[order]+=Math.cos(phase)*weights[cylinder]*magnitude/6;
      imag[order]+=Math.sin(phase)*weights[cylinder]*magnitude/6;
    }
  }
  return ctx.createPeriodicWave(real,imag);
}

function filter(ctx,type,frequency,q=.7) {
  const node=ctx.createBiquadFilter();
  node.type=type;
  node.frequency.value=frequency;
  node.Q.value=q;
  return node;
}

function oscillator(ctx,waveform,output,frequency=15) {
  const node=ctx.createOscillator();
  if(typeof waveform==='string') node.type=waveform;
  else node.setPeriodicWave(waveform);
  node.frequency.value=frequency;
  node.connect(output);
  return node;
}

export class EngineAudio {
  constructor(enabled) {
    this.enabled=enabled;
    this.volume=1;
  }

  async unlock() {
    if(!this.enabled) return;
    try {
      if(!this.master) this.build();
      if(this.ctx?.state==='suspended') await this.ctx.resume();
    } catch {
      // Audio can be unavailable on restricted devices. Driving still works.
    }
  }

  build() {
    const Context=window.AudioContext || window.webkitAudioContext;
    if(!Context) return;
    const ctx=this.ctx=new Context();
    this.master=ctx.createGain();
    this.master.gain.value=0;
    const limiter=ctx.createDynamicsCompressor();
    limiter.threshold.value=-12;
    limiter.knee.value=12;
    limiter.ratio.value=6;
    limiter.attack.value=.003;
    limiter.release.value=.16;
    this.master.connect(limiter).connect(ctx.destination);

    this.exhaust=this.engineLayer(
      firingWave(ctx,[1,.88,1,.91,.97,.86],30,.16),'lowpass',470);
    this.intake=this.engineLayer(
      firingWave(ctx,[.9,1,.78,1,.85,.94],56,.041),'bandpass',940);
    this.mechanical=this.engineLayer(
      firingWave(ctx,[1,.33,.71,.44,.83,.3],27,.19),'lowpass',340);

    this.noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
    const data=this.noise.getChannelData(0);
    for(let i=0;i<data.length;i++) data[i]=Math.random()*2-1;
    const loop=ctx.createBufferSource();
    loop.buffer=this.noise;
    loop.loop=true;
    this.road=this.noiseLayer(loop,410,.58);
    this.wind=this.noiseLayer(loop,1280,.58);
    this.turbo=this.noiseLayer(loop,2180,6);
    loop.start();
  }

  engineLayer(waveform,type,frequency) {
    const ctx=this.ctx;
    const tone=filter(ctx,type,frequency);
    const gain=ctx.createGain();
    gain.gain.value=0;
    const source=oscillator(ctx,waveform,tone);
    tone.connect(gain).connect(this.master);
    source.start();
    return {source,tone,gain};
  }

  noiseLayer(source,frequency,q) {
    const ctx=this.ctx;
    const tone=filter(ctx,'bandpass',frequency,q);
    const gain=ctx.createGain();
    gain.gain.value=0;
    source.connect(tone).connect(gain).connect(this.master);
    return {tone,gain};
  }

  update({rpm,gear,speed,throttle,brake}) {
    if(!this.master || !this.enabled) return;
    const t=this.ctx.currentTime;
    if(this.gear!==undefined && gear!==this.gear) this.shiftedAt=t;
    this.gear=gear;
    const sinceShift=t-(this.shiftedAt??-1);
    const load=brake ? 0 : Number(throttle)*(1-.78*Math.max(0,1-sinceShift/.15));
    const speedRatio=clamp(speed/MAX_SPEED,0,UNLOCKED_SPEED/MAX_SPEED);
    const rev=clamp((rpm-850)/6650,0,1);
    const idleFlutter=(1-rev)**3*(11*Math.sin(t*39)+17*Math.sin(t*21));
    const cycle=(rpm+idleFlutter)/120;
    const smooth=(param,value,time=.055)=>param.setTargetAtTime(value,t,time);

    smooth(this.master.gain,.8*this.volume,.05);
    for(const layer of [this.exhaust,this.intake,this.mechanical]) {
      smooth(layer.source.frequency,cycle, sinceShift<.19 ? .028 : .045);
    }
    smooth(this.exhaust.tone.frequency,330+rev*660+load*400);
    smooth(this.exhaust.gain.gain,.092+load*.125+rev*.019);
    smooth(this.intake.tone.frequency,470+rev*1180+load*470);
    smooth(this.intake.gain.gain,.021+load*(.062+rev*.063));
    smooth(this.mechanical.tone.frequency,255+rev*470);
    smooth(this.mechanical.gain.gain,.041+rev*.018);

    smooth(this.road.tone.frequency,305+speedRatio*360);
    smooth(this.road.gain.gain,speedRatio**1.2*.09+(brake ? speedRatio*.035 : 0));
    smooth(this.wind.gain.gain,speedRatio**2*.098);
    smooth(this.turbo.tone.frequency,1510+rev*1980+load*260,.18);
    smooth(this.turbo.gain.gain,rev*load*.075,.18);
  }

  impact({strength,side,barrier=false}) {
    if(!this.enabled || !this.master) return;
    const ctx=this.ctx, t=ctx.currentTime;
    const intensity=clamp(strength,0,1);
    const mix=ctx.createGain();
    mix.gain.value=.58+intensity*.71;
    if(ctx.createStereoPanner) {
      const pan=ctx.createStereoPanner();
      pan.pan.value=clamp(side,-1,1)*.5;
      mix.connect(pan).connect(this.master);
    } else {
      mix.connect(this.master);
    }

    const noiseBurst=(type,hz,q,delay,duration,volume,attack=.004)=>{
      const start=t+delay;
      const noise=ctx.createBufferSource();
      noise.buffer=this.noise;
      const tone=filter(ctx,type,hz,q);
      const envelope=ctx.createGain();
      envelope.gain.setValueAtTime(.001,start);
      envelope.gain.linearRampToValueAtTime(volume,start+attack);
      envelope.gain.exponentialRampToValueAtTime(volume*.7,start+attack+duration*.18);
      envelope.gain.exponentialRampToValueAtTime(.001,start+duration);
      noise.connect(tone).connect(envelope).connect(mix);
      noise.start(start,Math.random(),duration+.01);
    };

    // Chassis thump, bodywork crunch and a short, bright panel scrape.
    noiseBurst('lowpass',210+intensity*160,.73,0,.18+intensity*.16,barrier?.36:.76);
    noiseBurst('bandpass',barrier?1470:720+intensity*410,.78,0,.10+intensity*.12,.68);
    noiseBurst('bandpass',barrier?2900:2160,1.4,.018,.13+intensity*.26,.34+intensity*.25,.018);
    noiseBurst('highpass',3300,.7,.053,.11+intensity*.12,.17+intensity*.13);
    noiseBurst('bandpass',550,1.05,.09,.14,.22*intensity+.01);
    if(barrier) return;
    const gain=ctx.createGain();
    const frame=oscillator(ctx,'sine',gain);
    frame.frequency.setValueAtTime(82+intensity*23,t);
    frame.frequency.exponentialRampToValueAtTime(37,t+.14);
    gain.gain.setValueAtTime(.001,t);
    gain.gain.linearRampToValueAtTime(.13+intensity*.21,t+.012);
    gain.gain.exponentialRampToValueAtTime(.07+intensity*.12,t+.055);
    gain.gain.exponentialRampToValueAtTime(.001,t+.22);
    gain.connect(mix);
    frame.start(t);
    frame.stop(t+.23);
  }

  pass() {
    if(!this.enabled || !this.master) return;
    const ctx=this.ctx, t=ctx.currentTime;
    const gain=ctx.createGain();
    const note=oscillator(ctx,'sine',gain);
    note.frequency.setValueAtTime(590,t);
    note.frequency.exponentialRampToValueAtTime(890,t+.14);
    gain.gain.setValueAtTime(.001,t);
    gain.gain.linearRampToValueAtTime(.048,t+.013);
    gain.gain.exponentialRampToValueAtTime(.001,t+.19);
    gain.connect(this.master);
    note.start(t);
    note.stop(t+.2);
  }

  mute() {
    this.gear=undefined;
    this.shiftedAt=undefined;
    if(this.master) this.master.gain.setTargetAtTime(0,this.ctx.currentTime,.028);
  }
}
