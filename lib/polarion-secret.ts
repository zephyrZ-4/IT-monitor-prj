import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
function key(){
 const value=process.env.POLARION_SETTINGS_KEY||'';
 if(!/^[a-f0-9]{64}$/i.test(value))throw Error('服务器缺少有效的 Polarion 配置加密密钥');
 return Buffer.from(value,'hex');
}
export function encryptPat(value:string){
 if(!value)return '';const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),iv);
 const encrypted=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return [iv,cipher.getAuthTag(),encrypted].map(b=>b.toString('base64')).join('.');
}
export function decryptPat(value:string,label='PAT'){
 if(!value)return '';
 try{const [iv,tag,data]=value.split('.').map(s=>Buffer.from(s,'base64'));const decipher=createDecipheriv('aes-256-gcm',key(),iv);decipher.setAuthTag(tag);return Buffer.concat([decipher.update(data),decipher.final()]).toString('utf8');}
 catch{throw Error(`无法读取已保存的 ${label}，请检查服务器配置加密密钥或重新填写`);}
}
