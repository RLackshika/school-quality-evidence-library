// The curved portion of the sheet follows a cylinder. Integrating its tangent
// keeps the paper length constant as the outer edge rolls across the binding.
function bend(distance, radius) {
  if (distance <= 0) return [distance, 0];
  if (distance >= Math.PI * radius) return [Math.PI * radius - distance, 2 * radius];
  const angle = distance / radius;
  return [radius * Math.sin(angle), radius * (1 - Math.cos(angle))];
}

export function createCurl(viewport, stage, outgoing, incoming, direction, spreadMode) {
  const bounds = viewport.getBoundingClientRect();
  const surface = document.createElement('canvas');
  surface.className = 'curl-surface';
  surface.setAttribute('aria-hidden', 'true');
  Object.assign(surface.style, {left: bounds.left + 'px', top: bounds.top + 'px',
    width: bounds.width + 'px', height: bounds.height + 'px'});
  const density = Math.min(window.devicePixelRatio || 1, 2, 3600 / Math.max(bounds.width,bounds.height));
  surface.width = Math.max(1, Math.round(bounds.width * density));
  surface.height = Math.max(1, Math.round(bounds.height * density));
  const ctx = surface.getContext('2d');
  if (!ctx) return null;
  const rect = outgoing.getBoundingClientRect();
  const cx = rect.left + rect.width / 2 - bounds.left;
  const cy = rect.top + rect.height / 2 - bounds.top;
  const pages = sheet => [...sheet.querySelectorAll('canvas')].map(img =>
    ({img, w:parseFloat(img.style.width), h:parseFloat(img.style.height)}));
  const first = pages(direction > 0 ? outgoing : incoming);
  const last = pages(direction > 0 ? incoming : outgoing);
  const oldLeft = spreadMode && first.length === 2 ? first[0] : null;
  const front = first[first.length - 1];
  const back = spreadMode ? last[0] : null;
  const revealed = spreadMode ? last[1] : last[0];
  const mix = (a,b,t) => a + (b-a)*t;
  surface.style.background = getComputedStyle(viewport).background;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';

  function paper(page, x) {
    if (page) ctx.drawImage(page.img, x, cy - page.h/2, page.w, page.h);
  }
  function draw(progress, grip) {
    const t = direction > 0 ? progress : 1 - progress;
    const spineStart = cx + ((oldLeft?.w || 0) - front.w)/2;
    const spineEnd = spreadMode ? cx + (back.w - (revealed?.w || 0))/2 : cx - last[0].w/2;
    const spine = mix(spineStart,spineEnd,t);
    const w = mix(front.w,back?.w || front.w,t);
    const h = mix(front.h,back?.h || front.h,t);
    ctx.setTransform(density,0,0,density,0,0);
    ctx.clearRect(0,0,bounds.width,bounds.height);
    ctx.save();
    if (!spreadMode) {
      ctx.beginPath();
      ctx.rect(spine, 0, Math.max(w,last[0].w), bounds.height);
      ctx.clip();
    }
    if (oldLeft) paper(oldLeft, spine-oldLeft.w);
    paper(revealed, spine);
    const radius = w * .135;
    const crease = w - (w + Math.PI * radius)*t;
    const [rootX,rootZ] = bend(-crease,radius);
    const strips = Math.max(32, Math.min(180, Math.ceil(w/4)));
    const project = s => {
      const [x,z] = bend(s-crease,radius);
      const lift = (z-rootZ)/w;
      return {x:spine+x-rootX, y:cy + lift*h*(grip-.5)*.36, height:h*(1 + lift*.14)};
    };
    // The lifted edge casts its shadow onto the exposed paper beneath it.
    const edge = project(w);
    const shadowWidth = w * .09 * Math.sin(Math.PI*t);
    if (shadowWidth > 1) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const shadow = ctx.createLinearGradient(edge.x, 0, edge.x + shadowWidth, 0);
      shadow.addColorStop(0, 'rgba(38,30,22,.17)');
      shadow.addColorStop(1, 'rgba(38,30,22,0)');
      ctx.fillStyle = shadow;
      ctx.fillRect(edge.x, cy-h/2, shadowWidth, h);
      ctx.restore();
    }
    // Copy each flat region as a single image so its text stays continuous.
    const paintBand = (u, v, a, b, angle) => {
      const reverse = b.x < a.x;
      const img = reverse ? back?.img : front.img;
      const width = Math.abs(b.x-a.x);
      if (width <= .01) return;
      const x = Math.min(a.x,b.x), height = (a.height+b.height)/2, y = (a.y+b.y-height)/2;
      const dw = angle > 0 && angle < Math.PI ? width+.25/density : width;
      if (img) {
        ctx.drawImage(img,(reverse ? 1-v : u)*img.width,0,(v-u)*img.width,img.height,x,y,dw,height);
      } else {
        ctx.fillStyle = '#faf7ef';
        ctx.fillRect(x,y,dw,height);
      }
      const shade = Math.sin(angle)*.26;
      if (shade > .002) {
        ctx.fillStyle = 'rgba(53,42,31,'+shade+')';
        ctx.fillRect(x,y,dw,height);
      }
    };
    const start = Math.max(0,Math.min(w,crease));
    const end = Math.max(0,Math.min(w,crease+Math.PI*radius));
    if (start > 0) paintBand(0,start/w,project(0),project(start),0);
    const segments = Math.ceil((end-start)*strips/w);
    let a = project(start);
    for (let i=0;i<segments;i++) {
      const u = mix(start,end,i/segments)/w;
      const v = mix(start,end,(i+1)/segments)/w;
      const b = project(v*w);
      paintBand(u,v,a,b,((u+v)*w/2-crease)/radius);
      a = b;
    }
    if (end < w) paintBand(end/w,1,project(end),project(w),Math.PI);
    ctx.restore();
  }
  draw(0, .82);
  stage.parentNode.parentNode.append(surface);
  return {draw, remove(){surface.remove()}};
}
