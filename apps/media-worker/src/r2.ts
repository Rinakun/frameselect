import { S3Client } from "@aws-sdk/client-s3";

function required(name:string):string{const value=process.env[name];if(!value)throw new Error(`${name} belum dikonfigurasi`);return value}
export const r2=new S3Client({region:"auto",endpoint:process.env.R2_ENDPOINT??`https://${required("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,credentials:{accessKeyId:required("R2_ACCESS_KEY_ID"),secretAccessKey:required("R2_SECRET_ACCESS_KEY")}});
export const mediaBucket=required("R2_BUCKET");
