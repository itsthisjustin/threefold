import { artwork, selectCell } from 'threefold/generators/paint';

// Fixed 1280 by 720 game coordinates in the camera's viewmodel layer.
// Each movable child is independent so a script can enable or animate it.
export function screen(b, name, draw) {
  return b.moving(name,[0,0,0],{viewmodel:{fov:60,near:.01}},()=>{
    draw((id,x,y,w,h,paint,visible=false,depth=1,rows=1)=>{
      const unit=2*depth*Math.tan(Math.PI/6)/720;
      const mat=artwork(w,h,(g,row)=>paint(g,w,h,row),{cutout:true,rows});
      const make=()=>{
        const mesh=b.panel(mat,[(x-640)*unit,(360-y)*unit,-depth],w*unit,h*unit,{shadow:false});
        if (rows>1) selectCell(mesh,1,rows);
      };
      if (id) b.moving(id,[0,0,0],{},make).userData.previewHidden=!visible;
      else make();
    });
  });
}
