import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
const cors=(origin:string|null)=>{
  const allowed=new Set(["https://mphatsodraw-git.vercel.app","http://localhost:3000","http://127.0.0.1:5500"]);
  let safe="https://mphatsodraw-git.vercel.app";
  if(origin&&allowed.has(origin))safe=origin;
  else if(origin){try{const u=new URL(origin);if(u.protocol==="https:"&&u.hostname.startsWith("mphatsodraw-")&&u.hostname.endsWith("-obriensibande-7013.vercel.app"))safe=origin;}catch{}}
  return {"Access-Control-Allow-Origin":safe,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
};};
const json=(body:unknown,status=200,headers:Record<string,string>={})=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json"}});
const sha=async(value:string)=>{const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");};
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
const safeError=(message:string)=>new Response(JSON.stringify({error:message}),{status:400,headers:{"Content-Type":"application/json"}});
Deno.serve(async(req)=>{
 const headers=cors(req.headers.get("origin"));
 if(req.method==="OPTIONS")return new Response("ok",{headers});
 if(req.method!=="POST")return json({error:"POST only"},405,headers);
 try{
  const body=await req.json();
  const joinToken=body.joinToken;
  if(typeof joinToken!=="string"||!/^[a-f0-9]{64}$/.test(joinToken))return json({error:"This group link is invalid or has expired."},400,headers);
  const supabase=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ip=(req.headers.get("x-forwarded-for")||req.headers.get("cf-connecting-ip")||"unknown").split(",")[0].trim();
  const action=String(body.action||"preview");
  const limit=await supabase.rpc("consume_draw_rate_limit",{p_key:await sha("group:"+action+":"+ip),p_limit:action==="claim"?12:60});
  if(limit.error)throw limit.error;
  if(limit.data!==true)return json({error:"Too many requests. Please wait a little and try again."},429,headers);

  const joinHash=await sha(joinToken);
  const {data:draw,error:drawError}=await supabase.from("draws")
    .select("id,title,expires_at,group_pin_hash,organizer_token_hash")
    .eq("group_link_token_hash",joinHash).eq("participation_mode","group").single();
  if(drawError||!draw)return json({error:"This group link is invalid or has expired."},404,headers);
  if(draw.expires_at&&new Date(draw.expires_at).getTime()<=Date.now())return json({error:"This group link has expired."},410,headers);

  if(action==="preview"){
    const {data:people,error}=await supabase.from("draw_participants").select("id,display_name,claimed_at").eq("draw_id",draw.id).order("created_at",{ascending:true});
    if(error)throw error;
    const list=(people||[]).map(p=>({id:p.id,name:p.display_name,claimed:!!p.claimed_at}));
    return json({title:draw.title,participants:list.filter(p=>!p.claimed),total:list.length,claimed:list.filter(p=>p.claimed).length,remaining:list.filter(p=>!p.claimed).length},200,headers);
  }

  if(action==="claim"){
    const participantId=String(body.participantId||"");
    const pin=String(body.pin||"");
    if(!/^[0-9]{6}$/.test(pin))return json({error:"Enter the 6-digit group access code."},400,headers);
    if(!/^[0-9a-f-]{36}$/i.test(participantId))return json({error:"Choose your name from the list."},400,headers);
    const revealToken=token(),wishlistToken=token();
    const {data,error}=await supabase.rpc("claim_group_participant",{
      p_group_token_hash:joinHash,
      p_group_pin_hash:await sha(pin),
      p_participant_id:participantId,
      p_reveal_token_hash:await sha(revealToken),
      p_wishlist_token_hash:await sha(wishlistToken)
    });
    if(error){
      const msg=String(error.message||"");
      if(msg.includes("already been claimed"))return json({error:"That name has already been claimed. Please choose another."},409,headers);
      if(msg.includes("access code is incorrect"))return json({error:"The group access code is incorrect."},403,headers);
      if(msg.includes("invalid or has expired"))return json({error:"This group link is invalid or has expired."},410,headers);
      throw error;
    }
    const base=Deno.env.get("PUBLIC_APP_URL")||"https://mphatsodraw-git.vercel.app";
    return json({ok:true,name:data.participant_name,title:data.draw_title,revealUrl:base+"/#reveal="+revealToken,wishlistUrl:base+"/#wishlist="+wishlistToken},200,headers);
  }

  if(action==="status"){
    const organizerToken=body.organizerToken;
    if(typeof organizerToken!=="string"||!/^[a-f0-9]{64}$/.test(organizerToken))return json({error:"Organiser link is invalid."},400,headers);
    const {data:owner,error:ownerError}=await supabase.from("draws").select("id,title,expires_at").eq("id",draw.id).eq("organizer_token_hash",await sha(organizerToken)).single();
    if(ownerError||!owner)return json({error:"Organiser link is invalid."},403,headers);
    const {data:people,error}=await supabase.from("draw_participants").select("display_name,claimed_at").eq("draw_id",draw.id).order("created_at",{ascending:true});
    if(error)throw error;
    const list=people||[],claimed=list.filter(p=>!!p.claimed_at).length;
    return json({title:owner.title,total:list.length,claimed,remaining:list.length-claimed,participants:list.map(p=>({name:p.display_name,claimed:!!p.claimed_at}))},200,headers);
  }
  return json({error:"Unknown group action."},400,headers);
 }catch(e){console.error(e);return json({error:"Group participation could not be completed. Please try again."},500,headers);}
});