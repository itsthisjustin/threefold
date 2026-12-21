import { faceButton } from 'threefold/generators/paint';
import { screen } from '../lib/screen.js';

const ink='#123432',paper='#fff2d0',honey='#ffc15a',teal='#235552';
const round=(g,x,y,w,h,r,c)=>{
  g.fillStyle=c;
  g.beginPath();g.roundRect(x,y,w,h,r);g.fill();
};

function frame(g,w,h,color=teal){
  round(g,0,0,w,h,21,'#143535');
  round(g,3,3,w-6,h-9,19,'#f9cf8f');
  round(g,5,5,w-10,h-13,16,color);
}
function text(g,label,x,y,size,color=paper,align='left'){
  g.font='bold '+size+'px sans-serif';
  g.textAlign=align;
  g.fillStyle=color;
  g.fillText(label,x,y);
}

function emblem(g,mill) {
  g.save();
  g.translate(48,42);
  if(mill) {
    round(g,-10,-8,20,31,4,paper);
    round(g,-4,12,8,11,3,'#9f4830');
    g.translate(0,-5); g.rotate(-.49);
    for(let k=0;k<4;k++){
      round(g,-4,-26,8,23,2,'#f97345');
      round(g,-4,-21,8,4,0,paper);
      g.rotate(Math.PI/2);
    }
    round(g,-5,-5,10,10,5,honey);
  } else {
    round(g,-20,-6,40,25,3,paper);
    round(g,-14,2,13,12,2,ink);
    round(g,3,2,11,19,2,teal);
    for(let k=0;k<5;k++)round(g,-25+k*10,-16,10,16,4,k%2?paper:'#36b7d0');
  }
  g.restore();
}

// The viewmodel is drawn in a separate projection, so every panel stays
// at the same screen coordinate as the world camera moves into the cab.
export function railHud(b,plan){
  screen(b,'timetable',panel=>{
    for(const k of [0,1]) panel('order'+k,186,65,324,86,(g,w,h)=>{
      frame(g,w,h);
      emblem(g,k===0);
      text(g,'NEXT DELIVERY',88,33,14,honey);
      text(g,k?'Orchard Market':'Apple Mill',87,61,24);
      for(let j=0;j<3;j++)round(g,241+j*21,25,15,10,5,ink);
    },plan.orders[0]===k);
    for(let i=0;i<3;i++) panel('stamp'+i,272.5+i*21,52,15,10,g=>round(g,0,0,15,10,5,honey),false,.98);
    const prompts={
      signal:['BRIDGE AHEAD','Sound the horn now'],
      sounded:['WHISTLE SOUNDED','On time for the crossing'],
      clear:['TRACK BLOCKED',['Hold X or tap the rocks to dig','Tap Dig or chip away at the rocks','Hold the left face button to dig']],
      idle:['AT THE DEPOT','Set the points and press Go'],
      rolling:['ON THE MOVE','Change track before the fork'],
      committed:['POINTS LOCKED','Arriving at the mill'],
      committedShop:['POINTS LOCKED','Arriving at the market'],
      braking:['BRAKES ON','Press Go to keep moving'],
      unloading:['AT THE PLATFORM','Unloading the apples'],
      received:['DELIVERED','Closing the wagon gate'],
      rejected:['WRONG PLATFORM','Return with your cargo'],
      reverse:['RETURNING','Backing up to the depot'],
      finished:['ROUTE COMPLETE','All three loads delivered'],
    };
    for(const [id,[heading,detail]] of Object.entries(prompts))panel(id,1066,65,378,86,(g,w,h,row)=>{
      frame(g,w,h);
      text(g,heading,24,33,15,honey);
      text(g,Array.isArray(detail)?detail[row]:detail,24,61,20);
      if(id==='clear')for(let i=0;i<3;i++) round(g,299+i*15,23,12,11,3,i===2?'#f49465':'#d06d41');
    },id==='clear',1,Array.isArray(detail)?detail.length:1);
    const pad={A:'←',D:'→',W:'↑',SPACE:0,F:1,X:2,C:3};
    function button(id,x,w,label,key,bright,visible){
      panel(id,x,659,w,68,(g,w,h,row)=>{
        frame(g,w,h,bright?honey:teal);
        const color=bright?ink:paper;
        if(row===1) return text(g,label,w/2,39,23,color,'center');
        const symbol=row===2?pad[key]:key;
        const width=symbol.length>1?69:36;
        if(typeof symbol==='number') faceButton(g,34,32,symbol,color,bright?'#a66a26':'#6d9b93');
        else {
          round(g,16,15,width,34,9,color);
          text(g,symbol,16+width/2,38,width>36?15:20,bright?paper:ink,'center');
        }
        text(g,label,width+27,39,20,color);
      },visible,bright?.98:1,3);
    }
    button('millButton',253,162,'Mill','A',false);
    button('toMill',253,162,'Mill','A',true,true);
    button('marketButton',432,178,'Market','D',false,true);
    button('toMarket',432,178,'Market','D',true);
    button('depart',640,212,'Go','SPACE',false,true);
    button('halt',640,212,'Brake','SPACE',true);
    button('excavate',839,162,'Dig','X',true,true);
    button('reset',839,162,'Reset','F',false);
    button('horn',839,162,'Horn','W',false);
    button('soundNow',839,162,'Horn','W',true);
    button('ride',1023,187,'Ride','C',false,true);
    button('map',1023,187,'Map','C',true);
    panel('victory',640,360,480,218,(g,w,h,row)=>{
      frame(g,w,h);
      text(g,'ORCHARD LINE',240,46,17,honey,'center');
      text(g,'All stops served',240,96,39,paper,'center');
      for(let i=0;i<3;i++) round(g,171+i*51,116,36,36,18,ink);
      text(g,['Press F to play again','Tap to play again','Right face button to restart'][row],240,181,19,paper,'center');
    },false,.96,3);
    for(let i=0;i<3;i++)panel('badge'+i,589+i*51,385,36,36,g=>{
      g.fillStyle=honey;
      g.beginPath();
      for(let j=0;j<10;j++){
        const radius=j%2?8:17, angle=j*Math.PI/5;
        g.lineTo(18+radius*Math.sin(angle),18-radius*Math.cos(angle));
      }
      g.closePath();g.fill();
    },false,.95);
  });
}
