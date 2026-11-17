// Importa apenas as chaves e modelos de uma instalação anterior, sem copiar configurações antigas de venda.
const fs=require('node:fs');
const path=require('node:path');
const {parseEnv}=require('node:util');
const dest=path.join(__dirname,'.env');
const source=process.argv[2];
try {
  if(fs.existsSync(dest))throw Error('O .env já existe. Não sobrescrevi suas configurações. Edite-o diretamente.');
  const base=fs.readFileSync(path.join(__dirname,'.env.example'),'utf8');
  let previous={};
  if(source)previous=parseEnv(fs.readFileSync(path.resolve(source),'utf8'));
  const importKeys=new Set(['REVGAS_API_KEY','GEMINI_API_KEY','GEMINI_MODEL','GEMINI_EMBED_MODEL']);
  const output=base.replace(/^([A-Z_]+)=.*$/gm,(line,k)=>importKeys.has(k)&&previous[k]&&!/[\r\n]/.test(previous[k])?`${k}=${previous[k]}`:line);
  fs.writeFileSync(dest,output,{flag:'wx',mode:0o600});
  console.log('.env criado com as configurações v7. '+(source?'Chaves/modelos importados sem exibição.':'Abra .env e preencha as duas chaves.'));
  console.log('Venda real bloqueada. Porta: 3002.');
}catch(e){console.error(e.message);process.exitCode=1;}
