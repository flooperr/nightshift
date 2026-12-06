export function makeExitSign(sign) {
  const canvas=document.createElement('canvas');
  canvas.width=640;
  canvas.height=230;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle=sign.cash?'#152e41':'#07563d';
  ctx.fillRect(0,0,640,230);
  ctx.strokeStyle=sign.cash?'#86f4ff':'#e4efe8';
  ctx.lineWidth=5;
  ctx.strokeRect(7,7,626,216);
  ctx.fillStyle='#e4efe8';
  if(sign.number) {
    ctx.font='bold 31px sans-serif';
    ctx.textAlign='right';
    ctx.fillText('EXIT '+sign.number,607,48,225);
  }
  ctx.textAlign='left';
  ctx.font='bold 53px sans-serif';
  ctx.fillText(sign.name,34,113,573);
  ctx.font='bold 30px sans-serif';
  if(sign.secondary) ctx.fillText(sign.secondary,35,159,565);
  ctx.font='bold 27px sans-serif';
  ctx.fillText(sign.label||'↗',35,200,565);
  return canvas;
}
