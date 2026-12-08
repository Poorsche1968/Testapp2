import { PDFDocument } from 'pdfkit';
import { renderWorkPdf } from '../public/work-pdf.js';

export function buildWorkPdf(report,kind='combined',logo=null){
  const doc=new PDFDocument({size:'A4',margins:{top:32,bottom:50,left:40,right:40},bufferPages:true});
  return new Promise((resolve,reject)=>{
    const chunks=[];
    doc.on('data',(chunk)=>chunks.push(chunk));
    doc.on('error',reject);
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    try{renderWorkPdf(doc,report,kind,logo);doc.end();}catch(error){reject(error);}
  });
}
