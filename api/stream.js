import { fetchPlayback } from '../scripts/playback.mjs';
export default async function handler(req,res){
 res.setHeader('Access-Control-Allow-Origin','*');
 res.setHeader('Access-Control-Allow-Methods','GET,OPTIONS');
 if(req.method==='OPTIONS')return res.status(204).end();
 const {movieId,episode}=req.query||{};
 if(!movieId)return res.status(400).json({error:'movieId wajib'});
 try{
  const p=await fetchPlayback(movieId,Number(episode)||1,{retries:2});
  res.setHeader('Cache-Control','s-maxage=1800, stale-while-revalidate=3600');
  return res.status(200).json({movieId,totalEps:p.totalEps,releasedEps:p.releasedEps,
   episodes:[{ep:p.episode,chapterName:p.chapterName,qualities:p.qualities,subtitle:p.subtitle}]});
 }catch(e){return res.status(502).json({error:String(e.message||e),debug:e.debug||null})}
}
