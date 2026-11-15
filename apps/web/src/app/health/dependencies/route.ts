import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@frameselect/db";
import { getRedis } from "@/lib/redis";
export const dynamic="force-dynamic";
export async function GET(request:Request){const expected=process.env.HEALTH_TOKEN;if(expected&&request.headers.get("authorization")!==`Bearer ${expected}`)return NextResponse.json({error:"unauthorized"},{status:401});const checks:{database:string;redis:string}={database:"unknown",redis:"unknown"};try{await db.execute(sql`select 1`);checks.database="ok"}catch{checks.database="error"}try{checks.redis=await getRedis().ping()==="PONG"?"ok":"error"}catch{checks.redis="error"}const healthy=Object.values(checks).every(value=>value==="ok");return NextResponse.json({status:healthy?"ok":"degraded",checks},{status:healthy?200:503,headers:{"Cache-Control":"no-store"}})}
