// Offline, edge-guided filtering for the noisy indirect component of our Cycles
// light bakes. Preserve exact silhouette coverage and high contrast features.
// g++ -O3 -fopenmp art/resolve.cpp -l:libwebp.so.7 -o /tmp/resolve
#include <cmath>
#include <vector>
#include <algorithm>
#include <fstream>
#include <iterator>
#include <iostream>
using Byte=unsigned char;
extern "C" {
  Byte* WebPDecodeRGBA(const Byte*,size_t,int*,int*);
  size_t WebPEncodeRGBA(const Byte*,int,int,int,float,Byte**);
  void WebPFree(void*);
}
int main(int argc,char**argv){
  for(int arg=1;arg<argc;arg++){
    std::ifstream input(argv[arg],std::ios::binary);
    std::vector<Byte> file((std::istreambuf_iterator<char>(input)),{});
    int w,h;
    Byte *pix=WebPDecodeRGBA(file.data(),file.size(),&w,&h);
    if(!pix) return 1;
    std::vector<Byte> out(pix,pix+4*w*h);
    const bool traffic=w>3000;
    const int radius=traffic?2:3;
    float spatial[19],weight[65536];
    for(int i=0;i<19;i++) spatial[i]=expf(-i*(traffic?.43f:.235f));
    for(int i=0;i<65536;i++) weight[i]=expf(-i/(traffic?1600.f:1120.f));
    #pragma omp parallel for
    for(int y=radius;y<h-radius;++y)for(int x=radius;x<w-radius;++x){
      int a=(x+w*y)*4;
      if(pix[a+3]<240)continue;
      // Median guide removes isolated Monte Carlo fireflies without spreading
      // their energy into the adjacent leather, stitch line or glass.
      int guide[3];
      for(int k=0;k<3;k++){
        int v[9],j=0;
        for(int i=-1;i<=1;i++) for(int l=-1;l<=1;l++)
          v[j++]=pix[a+4*(i*w+l)+k];
        std::nth_element(v,v+4,v+9);
        int delta=pix[a+k]-v[4];
        guide[k]=v[4]+(std::abs(delta)>35?delta:delta/3);
      }
      float sums[3]={},sum=0;
      for(int i=-radius;i<=radius;i++) for(int j=-radius;j<=radius;j++){
        auto q=pix+a+4*(i*w+j);
        if(q[3]<240)continue;
        int r=q[0]-guide[0],g=q[1]-guide[1],b=q[2]-guide[2];
        float wt=spatial[i*i+j*j]*weight[std::min(65535,r*r+2*g*g+b*b)];
        for(int k=0;k<3;++k)sums[k]+=wt*q[k];
        sum+=wt;
      }
      for(int k=0;k<3;k++)out[a+k]=std::lround(sums[k]/sum);
    }
    Byte* result=nullptr;
    size_t size=WebPEncodeRGBA(out.data(),w,h,w*4,97,&result);
    if(!size)return 2;
    std::ofstream dest(argv[arg],std::ios::binary);
    dest.write(reinterpret_cast<char*>(result),size);
    if(!dest)return 3;
    WebPFree(result);WebPFree(pix);
    std::cout<<argv[arg]<<" "<<size<<" bytes\n";
  }
}
