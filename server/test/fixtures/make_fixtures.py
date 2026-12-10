import copy
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from lxml import etree
import docx
from docx.shared import Inches as DIn

import os
# Regenerates the test fixtures. Needs: python-pptx, python-docx, and clip.mp4 + poster.png in this folder
# (ffmpeg -f lavfi -i testsrc=duration=6:size=640x360:rate=25 -f lavfi -i sine=frequency=440:duration=6 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest clip.mp4).
d=os.path.dirname(os.path.abspath(__file__))+'/'
prs=Presentation(); prs.slide_width=Inches(13.333); prs.slide_height=Inches(7.5)
L=prs.slide_layouts
s1=prs.slides.add_slide(L[0]); s1.shapes.title.text='Forces and Motion'; s1.placeholders[1].text='Grade 9 Physics'
s1.notes_slide.notes_text_frame.text='Welcome the class. Ask: what makes things move?'
s2=prs.slides.add_slide(L[5]); s2.shapes.title.text='Watch: Motion in action'
mv=s2.shapes.add_movie(d+'clip.mp4', Inches(3.5), Inches(1.8), Inches(6.4), Inches(3.6), poster_frame_image=d+'poster.png', mime_type='video/mp4')
s2.notes_slide.notes_text_frame.text='Play the video, pause at 0:03 and ask what changed.'
s3=prs.slides.add_slide(L[5]); s3.shapes.title.text='Speed of objects'
cd=CategoryChartData(); cd.categories=['Walk','Bike','Car']; cd.add_series('km/h',(5,18,60))
s3.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1),Inches(1.6),Inches(6),Inches(4.5), cd)
tb=s3.shapes.add_table(3,2,Inches(7.5),Inches(1.8),Inches(5),Inches(1.5)).table
for i,(a,b) in enumerate([('Object','Speed'),('Walk','5 km/h'),('Car','60 km/h')]): tb.cell(i,0).text=a; tb.cell(i,1).text=b
s4=prs.slides.add_slide(L[5]); s4.shapes.title.text='Hidden backup slide'
s4._element.set('show','0')
s5=prs.slides.add_slide(L[1]); s5.shapes.title.text="Newton's First Law"
tf=s5.placeholders[1].text_frame; tf.text='An object stays at rest or in motion unless a force acts on it.'
p=tf.add_paragraph(); r=p.add_run(); r.text='Read more on Wikipedia'; r.hyperlink.address='https://en.wikipedia.org/wiki/Newton%27s_laws_of_motion'
s5.notes_slide.notes_text_frame.text='Demo with a ball on the desk.'
# transition + simple appear animation on s5
P='http://schemas.openxmlformats.org/presentationml/2006/main'
sld=s5._element
trans=etree.SubElement(sld,'{%s}transition'%P); trans.set('spd','med'); etree.SubElement(trans,'{%s}fade'%P)
timing=etree.fromstring('''<p:timing xmlns:p="%s"><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="1" presetClass="entr" presetSubtype="0" fill="hold" nodeType="clickEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="3"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>'''%P)
sld.append(timing)
# custom font not installed
s5.shapes.title.text_frame.paragraphs[0].runs[0].font.name='Gill Sans MT'
prs.save(d+'forces.pptx')

doc=docx.Document(); doc.add_heading('Water Cycle Worksheet',0)
doc.add_paragraph('Name: ____________    Date: ________')
doc.add_heading('Part A: Vocabulary',1)
t=doc.add_table(rows=4,cols=2); t.style='Table Grid'
for i,(a,b) in enumerate([('Term','Meaning'),('Evaporation',''),('Condensation',''),('Precipitation','')]): t.cell(i,0).text=a; t.cell(i,1).text=b
doc.add_heading('Part B: Diagram',1); doc.add_picture(d+'poster.png', width=DIn(4))
doc.add_paragraph('Label the diagram above.')
doc.add_page_break(); doc.add_heading('Part C: Explain',1)
for i in range(1,4): doc.add_paragraph(f'Question {i}: Explain in your own words what happens during the water cycle stage shown.', style='List Number')
doc.save(d+'worksheet.docx')
print('ok')
