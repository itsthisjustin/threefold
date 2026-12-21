import { faceButton } from 'threefold/generators/paint';
import { screen } from '../lib/screen.js';

const phosphor='#99e7bf', dark='#091719', amber='#ffd696';
function label(g, title, x, y, width, color=phosphor) {
  g.fillStyle=dark;
  g.beginPath(); g.roundRect(x-width/2,y-30,width,60,9); g.fill();
  g.strokeStyle=color; g.lineWidth=2; g.stroke();
  g.font='bold 22px monospace';
  g.fillStyle=color; g.textAlign='center'; g.textBaseline='middle';
  g.fillText(title,x,y+1);
}

export function controls(b) {
  screen(b,'depotPad',panel=>{
    panel('walkPad',144,576,244,244,g=>{
      g.translate(122,122);
      g.beginPath(); g.arc(0,0,100,0,Math.PI*2);
      g.strokeStyle=dark; g.lineWidth=10; g.stroke();
      g.strokeStyle=phosphor; g.lineWidth=3; g.stroke();
      for(let i=0;i<4;i++){
        g.rotate(Math.PI/2);
        g.beginPath();g.moveTo(-14,-68);g.lineTo(0,-80);g.lineTo(14,-68);
        g.lineWidth=11;g.strokeStyle=dark;g.stroke();
        g.lineWidth=5;g.strokeStyle=phosphor;g.stroke();
      }
    });
    panel('walkThumb',144,576,82,82,g=>{
      g.fillStyle=dark;g.beginPath();g.arc(41,41,38,0,Math.PI*2);g.fill();
      g.strokeStyle=phosphor;g.lineWidth=4;g.stroke();
      g.fillStyle=phosphor;g.beginPath();g.arc(41,41,9,0,Math.PI*2);g.fill();
    },false,.98);
    panel('chestButton',1166,60,182,72,g=>label(g,'LIGHT',91,36,168,amber));
    panel('dragHint',661,661,512,72,g=>label(g,'DRAG TO LOOK    /    TAP TO USE',256,36,496));
    panel('exitButton',640,663,208,72,g=>label(g,'BACK',104,36,192));
    panel('standbyButton',856,663,208,72,g=>label(g,'STANDBY',104,36,192,amber));

    // Keep input prompts separate from the text printed on the equipment.
    const hints = [
      [['E',0,'DISPATCH']], [['E',0,'DRAWER']], [['E',0,'TAKE FUSE']], [['E',0,'RADIO']],
      [['E',0,'BACK'],['F',1,'STANDBY']],
      [['A / D','←   →','TUNE'],['E',0,'CALL'],['F',1,'BACK']],
      [['E',0,'BACK']],
    ];
    panel('equipmentHint',640,663,740,72,(g,w,h,row)=>{
      const items=hints[Math.floor(row/2)], width=236;
      let x=(w-items.length*width)/2;
      for (const [key,button,verb] of items) {
        const symbol=row%2 ? button : key;
        label(g,'',x+width/2,h/2,width-8);
        if (typeof symbol==='number') faceButton(g,x+47,h/2,symbol,amber,'#52776c');
        else {
          g.fillStyle=amber;
          g.fillText(symbol,x+47,h/2+1);
        }
        g.fillStyle=phosphor;
        g.fillText(verb,x+148,h/2+1);
        x+=width;
      }
    },false,1,hints.length*2);
    panel('radioButtons',640,662,886,76,g=>{
      label(g,'BACK',98,38,182,amber);
      label(g,'−  TUNE',326,38,214);
      label(g,'TUNE  +',554,38,214);
      label(g,'CALL',786,38,187,amber);
    });
  });
}
