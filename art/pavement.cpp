// Tileable 22.7 x 48 metre freeway surface. The lamp and marking passes
// are separate so this same material can be lit in both renderers.
// g++ -O3 art/pavement.cpp -l:libwebp.so.7 -o /tmp/pave && /tmp/pave
#include <cmath>
#include <cstdint>
#include <algorithm>
#include <vector>
#include <fstream>
extern "C" size_t WebPEncodeRGB(const unsigned char*,int,int,int,float,unsigned char**);
using namespace std;
constexpr int W=1536,H=3072;
float randCell(int x,int y){
 uint32_t k=x*19483457u+y*78081341u+78231;
 k=(k^(k>>15))*0x2c1b3c6du;k=(k^(k>>12))*0x297a2d39u;
 return ((k^(k>>15))&65535)/65535.f-.5f;
}
float mix(float a,float b,float t){return a+(b-a)*t;}
float noise(float x,float y,int period){
 int a=floor(x),b=floor(y);x-=a;y-=b;b=(b%period+period)%period;
 int c=(b+1)%period;
 return mix(mix(randCell(a,b),randCell(a+1,b),x*x*(3-2*x)),
            mix(randCell(a,c),randCell(a+1,c),x*x*(3-2*x)),y*y*(3-2*y));
}
float bell(float x){return expf(-x*x);}
int main(){
 vector<unsigned char> rgb(W*H*3);
 for(int j=0;j<H;j++)for(int i=0;i<W;i++){
   float x=((i+.5f)/W-.5f)*22.7f,v=1-(j+.5f)/H,z=v*48;
   auto n=[&](float f,int cycles){return noise(x*f+237,v*cycles,cycles);};
   float lane=round(x/3.65f),d=x-lane*3.65f;
   float chips=randCell(i,j)*.66f+randCell(i+331,j)*.34f;
   float coarse=n(1.65,46),stone=n(28,1460),strata=n(6,8),aggregate=n(12,422);
   float wheels=abs(d+.078*n(.43,3)+.015*n(8,6))-.825;
   float traffic=bell(wheels/.30f)*(.81f+.29f*strata);
   float seam=abs(d+.012*n(2,28)+.004*stone)-1.73;
   float k=39+coarse*9+strata*7+aggregate*11+stone*13+chips*26+n(84,6)*4+n(.39,4)*10;
   k-=traffic*(10+n(29,4)*10);
   k+=bell(d/.44f)*3;
   k-=bell(seam/.017f)*16+bell(seam/.09f)*3;
   // Spaced transverse expansion joints and sealant repairs with meandering edges.
   float joint=remainderf(z+lane*.052+.023*n(3,2)+.008*stone,6);
   k-=bell(joint/.021f)*15+bell(joint/.11f)*2;
   k+=bell((joint-.027f)/.012f)*5;
   float line=abs(d-.3f+.6*n(.3,7)+.10*n(.6,50)+.029*n(2.3,231));
   if(n(.21,5)>.10f)k-=bell(line/.026f)*15;
   if(chips>.39)k+=15;
   float edge=clamp((abs(x)-9.13f)*1.7f,0.f,1.f);
   k*=1-.43*edge;
   for(int c=0;c<3;c++)rgb[3*(j*W+i)+c]=clamp(int(k+c*(3.55f+traffic+1.5*coarse)),8,100);
 }
 unsigned char* out=nullptr;
 auto len=WebPEncodeRGB(rgb.data(),W,H,3*W,88,&out);
 ofstream file("assets/pavement.webp",ios::binary);
 file.write((char*)out,len);
 return !file||!len;
}
