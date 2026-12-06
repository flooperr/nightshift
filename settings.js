const defaults={
  volume:'100',
  graphics:'high',
  motion:'full',
  mirrors:true,
  'hud-layout':'full',
  'traffic-density':'75',
};

export function connectSettings(dialog,prefs,apply) {
  const form=dialog.querySelector('form');
  const controls=Array.from(form.elements).filter(control=>Object.hasOwn(defaults,control.name));
  const byName=new Map(controls.map(control=>[control.name,control]));

  function read(control) {
    return control.type==='checkbox' ? control.checked : control.value;
  }

  function update() {
    for(const range of form.querySelectorAll('input[type="range"]')) {
      const percent=range.value+'%';
      range.setAttribute('aria-valuetext',percent);
      dialog.querySelector('output[for="'+range.id+'"]').value=percent;
    }
    apply(Object.fromEntries(controls.map(control=>[control.name,read(control)])));
  }

  for(const control of controls) {
    const fallback=control.name==='motion' && matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'reduced' : defaults[control.name];
    const saved=prefs.get(control.name,String(fallback));
    if(control.type==='checkbox') control.checked=saved==='true';
    else if(control.tagName==='SELECT') {
      control.value=Array.from(control.options).some(option=>option.value===saved) ? saved : fallback;
    } else {
      control.value=saved.trim()!=='' && Number.isFinite(Number(saved)) ? saved : fallback;
    }
  }
  form.addEventListener('input',event=>{
    const control=byName.get(event.target.name);
    if(!control || control.disabled) return;
    prefs.set(control.name,String(read(control)));
    update();
  });
  dialog.querySelector('#settings-reset').addEventListener('click',()=>{
    for(const control of controls) {
      if(control.disabled && control.name==='traffic-density') continue;
      const value=defaults[control.name];
      if(control.type==='checkbox') control.checked=value;
      else control.value=value;
      prefs.set(control.name,String(value));
    }
    update();
  });
  update();
  return {
    // Change one setting from outside the dialog (e.g. a shortcut key),
    // saving it and keeping the dialog's control in step.
    set(name,value) {
      const control=byName.get(name);
      if(control.type==='checkbox') control.checked=Boolean(value);
      else control.value=value;
      prefs.set(name,String(read(control)));
      update();
    },
    open(trafficLocked) {
      const traffic=byName.get('traffic-density');
      traffic.disabled=Boolean(trafficLocked);
      traffic.closest('.settings-row').hidden=Boolean(trafficLocked);
      dialog.querySelector('#settings-traffic-lock').hidden=!trafficLocked;
      if(trafficLocked) dialog.querySelector('#settings-traffic-lock').textContent=trafficLocked;
      if(!dialog.open) dialog.showModal();
    },
  };
}
