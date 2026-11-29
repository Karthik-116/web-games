import {createService} from './service.js';
const service=createService();
service.http.listen(process.env.PORT||3000,'0.0.0.0',()=>console.log('Anime Who listening on',service.http.address().port));
process.once('SIGTERM',()=>service.close());
process.once('SIGINT',()=>service.close());

