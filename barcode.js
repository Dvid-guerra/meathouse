export function barcode(id){
  // Code 39, numeric alphabet and start/stop character.
  const patterns=["nnnwwnwnn","wnnwnnnnw","nnwwnnnnw","wnwwnnnnn","nnnwwnnnw","wnnwwnnnn","nnwwwnnnn","nnnwnnwnw","wnnwnnwnn","nnwwnnwnn"];
  let x=12,bars="";
  for(const ch of "*"+id+"*"){
    const pattern=ch==="*"?"nwnnwnwnn":patterns[Number(ch)];
    [...pattern].forEach((v,i)=>{const w=v==="w"?3:1;if(i%2===0)bars+='<rect x="'+x+'" width="'+w+'" height="40"/>';x+=w});x++;
  }
  return '<svg aria-label="Código '+id+'" viewBox="0 0 '+(x+12)+' 40" preserveAspectRatio="none">'+bars+'</svg>';
}

