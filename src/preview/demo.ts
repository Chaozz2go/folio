import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Book, BookSummary } from "../api/types";

export function installDemo() {
  const summaries: BookSummary[] = [
    ["IT-Handbuch","#416b59","IT"],["Persönliche Notizen","#78634f","Privat"],
    ["Linux","#435b78","IT"],["Projekte","#685775","Arbeit"],
    ["Netzwerk","#526d70","IT"],["Wissenssammlung","#8a7049",null],
  ].map(([title,color,regal],i) => ({id:"demo-"+i,title:title!,color:color!,regal,cover:null,chapterCount:2,pageCount:3}));
  const books: Book[] = summaries.map(summary => ({summary,chapters:[
    {id:summary.id+"/grundlagen",title:"Grundlagen",pages:[
      {id:summary.id+"/grundlagen/einstieg.md",title:"Einführung",kind:"markdown"},
      {id:summary.id+"/grundlagen/checkliste.md",title:"Checkliste",kind:"markdown"}]},
    {id:summary.id+"/praxis",title:"Praxis",pages:[{id:summary.id+"/praxis/notizen.md",title:"Notizen",kind:"markdown"}]}
  ]}));
  const pages = new Map<string, string>(books.flatMap(b=>b.chapters.flatMap(c=>c.pages.map(p=>[p.id,`# ${b.summary.title}

## ${p.title}

Wissen strukturiert dokumentieren und jederzeit wiederfinden.

## Grundlagen

Diese Beispielseite dient ausschließlich der visuellen Vorschau von Folio.

- [x] Dokumentation anlegen
- [ ] Inhalte überprüfen
- [ ] Änderungen ergänzen

## Praxis

\`\`\`powershell
Get-ADUser -Filter *
\`\`\`

> Notizen, Checklisten und technische Dokumentation an einem Ort.
`] as const))));
  mockWindows("main");
  mockIPC((cmd,args) => {
    const a = args as Record<string,string>;
    switch(cmd) {
      case "get_shelf_path": return "Folio Design Demo";
      case "scan_shelf": return summaries;
      case "load_book": return books.find(b=>b.summary.id===a.bookId);
      case "read_page": return pages.get(a.pageId) ?? "";
      case "write_page": pages.set(a.pageId,a.content); return null;
      case "backup_now": return "Demo.zip";
      case "pdfs_missing_text": case "backlinks": case "list_versions": case "list_templates": case "link_targets": case "search": return [];
      default: return null;
    }
  }, {shouldMockEvents:true});
}
