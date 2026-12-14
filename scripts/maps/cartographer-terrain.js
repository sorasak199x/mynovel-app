"use strict";
const terrainGenerator=(()=>{
  const W=1280,H=800,C=160,R=100;
  function hash(x,y,s){let n=Math.imul(x+1,374761393)^Math.imul(y+1,668265263)^s;n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967296}
  function noise(x,y,k,s){x/=k;y/=k;const i=Math.floor(x),j=Math.floor(y);let u=x-i,v=y-j;u=u*u*(3-2*u);v=v*v*(3-2*v);const a=hash(i,j,s),b=hash(i+1,j,s),c=hash(i,j+1,s),d=hash(i+1,j+1,s);return (a+(b-a)*u)*(1-v)+(c+(d-c)*u)*v}
  function elevation(x,y,w){
    const nx=(x-C/2)/(C*.53),ny=(y-R/2)/(R*.58);
    const detail=noise(x,y,22,w.seed)*.58+noise(x,y,9,w.seed)*.30+noise(x,y,3,w.seed)*.12;
    return detail-(nx*nx+ny*ny)*.34+(w.preset==="islands"?-.12:.08);
  }
  function climate(h,x,y,seed){
    if(h<.215)return 0;
    if(h<.25)return 1;
    if(h<.29)return 2;
    if(h>.71||(y<R*.26&&h>.55))return 6;
    if(h>.58)return 5;
    const wet=noise(x,y,26,seed+401);
    if(wet<.38&&y>R*.43)return 7;
    return wet>.51&&h>.36?4:3;
  }
  const groundColors=[[29,91,124],[66,162,166],[213,195,145],[144,167,87],[88,132,76],[145,143,119],[222,231,231],[206,166,100]];
  function generateTerrain(w){
    const width=W/2,height=H/2;
    const pixels=new Uint8ClampedArray(width*height*4);
    const elevations=new Float32Array(width*height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      elevations[y*width+x]=elevation(x/4,y/4,w);
    }
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const pos=y*width+x,h=elevations[pos],kind=climate(h,x/4,y/4,w.seed);
      if(kind===0)continue;
      const slope=(elevations[pos-(x?1:0)]-h)*12+(elevations[pos-(y?width:0)]-h)*9;
      const grain=hash(x,y,w.seed)*.038;
      const shade=Math.max(.66,Math.min(1.3,1+slope+grain));
      const rgb=groundColors[kind];
      for(let k=0;k<3;k++)pixels[pos*4+k]=rgb[k]*shade;
      pixels[pos*4+3]=255;
    }
    const marks=[];
    const kinds={3:0,4:1,5:2,7:3,6:4};
    const widths=[30,57,82,65,74];
    const density=[.82,.16,.45,.76,.54];
    for(let y=12;y<H;y+=21)for(let x=12;x<W;x+=23){
      const n=hash(x,y,w.seed),px=x+(n-.5)*21,py=y+(hash(y,x,w.seed)-.5)*19;
      const h=elevation(px/8,py/8,w),t=climate(h,px/8,py/8,w.seed);
      const kind=kinds[t];
      if(kind===undefined||n<density[kind])continue;
      marks.push({kind,x:px,y:py,variant:hash(x+9,y,w.seed)>.5?1:0,width:widths[kind]*(.65+n*.42)});
    }
    return {pixels,width,height,marks};
  }
  return function generateWorld(world){
    if(!world.continental)return generateTerrain(world);
    const width=1920,height=1200,worldWidth=12800,worldHeight=8000;
    const pixels=new Uint8ClampedArray(width*height*4),marks=[];
    for(let i=0;i<6;i++){
      const seed=world.seed+i*7919;
      const region=generateTerrain({...world,seed});
      const left=i%3*640,top=Math.floor(i/3)*600+Math.floor(28+hash(i,3,seed)*150);
      for(let y=0;y<region.height;y++){
        const start=y*region.width*4;
        pixels.set(region.pixels.subarray(start,start+region.width*4),((top+y)*width+left)*4);
      }
      for(const mark of region.marks){
        marks.push({...mark,x:(left+mark.x/2)*worldWidth/width,y:(top+mark.y/2)*worldHeight/height});
      }
    }
    return {pixels,width,height,marks};
  };
})();
if(typeof document==="undefined"){
  self.onmessage=({data})=>{
    const result=terrainGenerator(data);
    self.postMessage(result,[result.pixels.buffer]);
  };
}
