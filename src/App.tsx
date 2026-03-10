import React, { useRef, Suspense } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { Droplets } from 'lucide-react';

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = `
  uniform float uTime;
  uniform vec2 uResolution;
  uniform float uHover;
  uniform float uData[10];

  varying vec2 vUv;

  // Simple 2D noise
  float hash(vec2 p) {
      vec3 p3  = fract(vec3(p.xyx) * .1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
  }

  float noise(vec2 x) {
      vec2 i = floor(x);
      vec2 f = fract(x);

      // Four corners in 2D of a tile
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));

      vec2 u = f * f * (3.0 - 2.0 * f);

      return mix(a, b, u.x) +
              (c - a)* u.y * (1.0 - u.x) +
              (d - b) * u.x * u.y;
  }

  float fbm(vec2 p) {
      float f = 0.0;
      float w = 0.5;
      for (int i = 0; i < 6; i++) {
          f += w * noise(p);
          p *= 2.0;
          w *= 0.5;
      }
      return f;
  }

  // SDF for a rounded box
  float sdRoundBox(vec2 p, vec2 b, float r) {
      vec2 q = abs(p) - b + r;
      return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }

  void main() {
      vec2 uv = vUv;
      vec2 p = uv * 2.0 - 1.0;
      float aspect = uResolution.y > 0.0 ? uResolution.x / uResolution.y : 1.0;
      p.x *= aspect;

      // Time scaled down for smooth flowing
      float t = uTime * 0.2;

      // --- Area Chart SDF Logic ---
      float chartWidth = 1.4;
      float startX = -chartWidth / 2.0;
      float normalizedX = (p.x - startX) / chartWidth;
      
      float chartSdf = 1.0;
      
      // Interpolate height
      float currentHeight = 0.0;
      if (normalizedX >= 0.0 && normalizedX <= 1.0) {
          float floatIndex = normalizedX * 9.0;
          int i0 = int(floor(floatIndex));
          int i1 = int(min(float(i0) + 1.0, 9.0));
          float f = fract(floatIndex);
          float t_interp = smoothstep(0.0, 1.0, f);
          
          float h0 = 0.0;
          float h1 = 0.0;
          
          for(int i=0; i<10; i++) {
              if(i == i0) h0 = uData[i];
              if(i == i1) h1 = uData[i];
          }
          currentHeight = mix(h0, h1, t_interp);
          
          float topY = -0.4 + currentHeight;
          float bottomY = -0.4;
          
          float dCurve = p.y - topY;
          
          if (p.y <= topY && p.y >= bottomY) {
              chartSdf = dCurve; // negative distance inside
          } else if (p.y > topY) {
              chartSdf = dCurve; // positive distance outside
          } else {
              chartSdf = bottomY - p.y;
          }
      } else {
          float dLeft = -normalizedX;
          float dRight = normalizedX - 1.0;
          chartSdf = max(dLeft, dRight);
      }

      // Smooth step for anti-aliasing the chart
      float chartMask = 1.0 - smoothstep(0.0, 0.01, chartSdf);

      // Background flow (upwards)
      vec2 bgFluidP = p;
      bgFluidP.y -= uTime * 0.15;

      // River flow (Left to Right flowing towards the latest time)
      vec2 riverFluidP = p;
      riverFluidP.x -= uTime * 0.4;
      riverFluidP.y *= 2.0; // horizontal stretch for current effect

      vec2 fluidP = mix(bgFluidP, riverFluidP, chartMask);
      
      float tBg = uTime * 0.2;
      float tRiver = uTime * 0.4;
      float tFluid = mix(tBg, tRiver, chartMask);

      // Domain warping for a more abstract, creative fluid effect
      vec2 q = vec2(0.0);
      q.x = fbm(fluidP * 0.5 + vec2(0.0, 0.0) + tFluid * 0.8);
      q.y = fbm(fluidP * 0.5 + vec2(5.2, 1.3) - tFluid * 0.6);
      
      vec2 r = vec2(0.0);
      r.x = fbm(fluidP * 0.8 + 5.0 * q + vec2(1.7, 9.2) + tFluid * 1.2);
      r.y = fbm(fluidP * 0.8 + 5.0 * q + vec2(8.3, 2.8) + tFluid * 1.0);
      
      float f = fbm(fluidP + 5.0 * r);

      // Add caustics/rippling light patterns
      float caustics = max(0.0, 1.0 - abs(f - 0.5) * 5.0);

      // Increase fluid density and turbulence inside the river chart
      f = mix(f, f * 1.3, chartMask);

      // Richer oceanic / river color palette
      vec3 deepWater = vec3(0.0, 0.1, 0.3); // Increased deep blue
      vec3 shallowWater = vec3(0.0, 0.4, 0.8); // Brighter mid-blue
      vec3 crestColor = vec3(0.2, 0.9, 1.0); // Vibrant cyan
      vec3 foamColor = vec3(0.8, 0.95, 1.0); // Slightly blueish white

      // Base fluid color mapped by FBM density (shift range down to favor deep water)
      vec3 fluidColor = mix(deepWater, shallowWater, clamp(f * 2.0, 0.0, 1.0));
      
      // Add mid-tone water details
      fluidColor = mix(fluidColor, crestColor, clamp(length(q) * 1.3, 0.0, 1.0)); 
      
      // Foam and active water details (Softened to prevent blown out whites)
      float foam = smoothstep(0.5, 0.9, f);
      fluidColor = mix(fluidColor, foamColor, foam * clamp(length(r.x) * 1.0, 0.0, 1.0));
      
      // Add glowing caustic highlights
      fluidColor += crestColor * caustics * 0.7;

      // Enhance lighting depth
      fluidColor = (f * f * f + 0.6 * f * f + 0.5 * f) * fluidColor;
      fluidColor *= 1.8; // Lower overall background brightness slightly

      // Deep dark tones for the background fluid
      vec3 bgFluidBase = mix(vec3(0.0, 0.01, 0.03), vec3(0.02, 0.05, 0.1), f);
      vec3 bgFluid = bgFluidBase + fluidColor * 0.15; 
      
      // -- CREATIVE CROSS SECTION ENHANCEMENT --
      // The river chart gets vibrant colors with depth shading
      // Darker at the bottom of the graph, lighter towards the top
      float depthGradient = smoothstep(-0.8, 0.8, p.y);
      vec3 chartFluid = mix(fluidColor * 0.8, fluidColor * 1.4, depthGradient);
      
      // Ensure the deep river blue dominates the cross-section
      chartFluid = mix(chartFluid, vec3(0.0, 0.4, 0.8), 0.35); 

      // Abstract Glowing Flow Lines (Data Streams) inside the fluid
      float lineFrequency = 12.0;
      float flowSpeed = tFluid * 2.5;
      
      float flowLines = sin((p.y + q.x * 0.4) * lineFrequency + flowSpeed) * 0.5 + 0.5;
      flowLines = pow(flowLines, 8.0);
      
      // Mask lines so they are strictly localized inside the liquid and soften them
      flowLines *= smoothstep(-0.6, 0.8, p.y);
      flowLines *= f * 1.5;
      
      vec3 energyColor = vec3(0.0, 0.8, 1.0); // Slightly deeper cyan
      chartFluid += energyColor * flowLines * 1.2; // Halved the line brightness
      
      chartFluid *= 1.0; // Removed extra brightness multiplier

      vec3 finalColor = mix(bgFluid, chartFluid, chartMask);

      // Add a bright, glowing boundary around the river
      float glow = exp(-max(chartSdf, 0.0) * 10.0) * 0.8;
      finalColor += vec3(0.0, 0.5, 1.0) * glow; // stronger blue glow

      // Soft boundary at the edges of the plane for pronounced fluid diffusion
      float edgeX = smoothstep(0.0, 0.4, uv.x) * smoothstep(1.0, 0.6, uv.x);
      float edgeY = smoothstep(0.0, 0.4, uv.y) * smoothstep(1.0, 0.6, uv.y);
      float edgeFade = pow(edgeX * edgeY, 0.4);
      finalColor *= edgeFade;

      gl_FragColor = vec4(finalColor, 1.0);
  }
`;

const FluidPlane = ({ isHovered, chartData }: { isHovered: boolean, chartData: number[] }) => {
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const { size } = useThree();

  // Smoothly animate hover state
  const hoverValue = useRef(0);

  const uniforms = React.useMemo(
    () => ({
      uTime: { value: 0 },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uHover: { value: 0 },
      uData: { value: new Array(10).fill(0.1) }
    }),
    []
  );

  useFrame((state, delta) => {
    if (materialRef.current) {
      const time = state.clock.elapsedTime;
      materialRef.current.uniforms.uTime.value = time;
      materialRef.current.uniforms.uResolution.value.set(size.width, size.height);

      // Smoothly interpolate hover value
      const targetHover = isHovered ? 1.0 : 0.0;
      hoverValue.current += (targetHover - hoverValue.current) * delta * 1.5;
      materialRef.current.uniforms.uHover.value = hoverValue.current;

      // Update data array
      materialRef.current.uniforms.uData.value = chartData;
    }
  });

  return (
    <mesh>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        depthWrite={false}
        depthTest={false}
      />
    </mesh>
  );
};

const RIVERS = [
  // East Coast / Northeast
  { name: 'Potomac River (DC)', id: '01646500' },
  { name: 'Hudson River (Green Island, NY)', id: '01358000' },
  { name: 'Delaware River (Trenton, NJ)', id: '01463500' },
  { name: 'Susquehanna River (Marietta, PA)', id: '01576000' },
  { name: 'Connecticut River (Montague, MA)', id: '01170500' },

  // South / Southeast
  { name: 'Tennessee River (Chattanooga, TN)', id: '03568000' },
  { name: 'Apalachicola River (Chattahoochee, FL)', id: '02358000' },
  { name: 'Savannah River (Augusta, GA)', id: '02197000' },
  { name: 'Roanoke River (Roanoke Rapids, NC)', id: '02080500' },

  // Midwest / Heartlands
  { name: 'Mississippi River (St. Louis, MO)', id: '07010000' },
  { name: 'Mississippi River (Vicksburg, MS)', id: '07289000' },
  { name: 'Missouri River (Hermann, MO)', id: '06934500' },
  { name: 'Missouri River (Omaha, NE)', id: '06610000' },
  { name: 'Ohio River (Sewickley, PA)', id: '03086000' },
  { name: 'Illinois River (Valley City, IL)', id: '05586100' },
  { name: 'Wabash River (Mt. Carmel, IL)', id: '03331500' },

  // Great Plains / Texas
  { name: 'Platte River (Louisville, NE)', id: '06805500' },
  { name: 'Trinity River (Romayor, TX)', id: '08066500' },
  { name: 'Brazos River (Richmond, TX)', id: '08114000' },
  { name: 'Colorado River (Austin, TX)', id: '08158000' },
  { name: 'Rio Grande (Albuquerque, NM)', id: '08330000' },

  // West / Southwest
  { name: 'Colorado River (Lees Ferry, AZ)', id: '09380000' },
  { name: 'Sacramento River (Freeport, CA)', id: '11447650' },
  { name: 'San Joaquin River (Vernalis, CA)', id: '11303500' },

  // Pacific Northwest
  { name: 'Columbia River (The Dalles, OR)', id: '14105700' },
  { name: 'Snake River (Anatone, WA)', id: '13334300' },
  { name: 'Willamette River (Portland, OR)', id: '14211720' },
  { name: 'Skagit River (Mount Vernon, WA)', id: '12200500' },

  // Alaska
  { name: 'Yukon River (Eagle, AK)', id: '15356000' },
];

export default function App() {
  const [isHovered, setIsHovered] = React.useState(false);
  const [chartData, setChartData] = React.useState<number[]>(new Array(10).fill(0.1));
  const [activeFlow, setActiveFlow] = React.useState<string>('Loading...');
  const [totalVolume, setTotalVolume] = React.useState<string>('Loading...');
  const [timeLabels, setTimeLabels] = React.useState<{ start: string, end: string }>({ start: '', end: '' });
  const [flowLabels, setFlowLabels] = React.useState<{ min: string, max: string }>({ min: '', max: '' });
  const [selectedRiver, setSelectedRiver] = React.useState(RIVERS[0]);

  React.useEffect(() => {
    const fetchFluidData = async () => {
      try {
        setActiveFlow('Loading...');
        setTotalVolume('Loading...');

        // Fetching real streamflow data from USGS Water Services API
        const response = await fetch(`https://waterservices.usgs.gov/nwis/iv/?format=json&sites=${selectedRiver.id}&period=P1D&parameterCd=00060`);
        const data = await response.json();

        const timeSeries = data?.value?.timeSeries?.[0];
        if (!timeSeries || !timeSeries.values || !timeSeries.values[0]) {
          throw new Error("No active discharge data available for this river.");
        }

        const values = timeSeries.values[0].value;

        if (values && values.length > 0) {
          // Get the latest flow rate
          const latestFlow = parseFloat(values[values.length - 1].value);
          setActiveFlow(`${(latestFlow / 1000).toFixed(1)}k cfs`);

          // Calculate an approximate total volume over the period
          const total = values.reduce((sum: number, item: any) => sum + parseFloat(item.value), 0);
          setTotalVolume(`${(total / 1000000).toFixed(1)}M cf`);

          // Get start and end times
          const startTime = new Date(values[0].dateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          const endTime = new Date(values[values.length - 1].dateTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          setTimeLabels({ start: startTime, end: endTime });

          // Sample 10 points for the chart
          const sampledData = [];
          const step = Math.max(1, Math.floor(values.length / 10));
          for (let i = 0; i < 10; i++) {
            const index = Math.min(i * step, values.length - 1);
            sampledData.push(parseFloat(values[index].value));
          }

          // Normalize data between 0.1 and 1.0 for the shader
          const min = Math.min(...sampledData);
          const max = Math.max(...sampledData);
          const range = max - min || 1;

          setFlowLabels({
            min: `${(min / 1000).toFixed(1)}k`,
            max: `${(max / 1000).toFixed(1)}k`
          });

          // Add a small base height of 0.1 and scale the rest to fit within 0.9 max height
          const normalizedData = sampledData.map(v => 0.1 + ((v - min) / range) * 0.8);
          setChartData(normalizedData);
        }
      } catch (error) {
        console.error("Failed to fetch fluid data:", error);
        setActiveFlow('Error');
        setTotalVolume('Error');
      }
    };

    fetchFluidData();
  }, [selectedRiver]);

  return (
    <div className="w-full h-screen bg-[#000000] text-neutral-200 font-sans overflow-hidden flex flex-col relative">
      {/* Header */}
      <header className="w-full p-8 flex justify-between items-center z-10 absolute top-0 left-0 pointer-events-none">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center border border-white/10 backdrop-blur-sm">
            <Droplets className="w-6 h-6 text-white" />
          </div>
          <div className="pointer-events-auto">
            <h1 className="text-2xl font-light tracking-wide text-white">AquaMetrics</h1>
            <select
              className="bg-transparent text-xs text-neutral-400 tracking-[0.2em] uppercase mt-1 outline-none cursor-pointer hover:text-white transition-colors appearance-none"
              value={selectedRiver.id}
              onChange={(e) => {
                const river = RIVERS.find(r => r.id === e.target.value);
                if (river) setSelectedRiver(river);
              }}
            >
              {RIVERS.map(river => (
                <option key={river.id} value={river.id} className="bg-neutral-900 text-white">
                  {river.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex gap-8 items-center pointer-events-auto">
          <div className="flex flex-col items-end pointer-events-none">
            <span className="text-xs text-neutral-500 uppercase tracking-[0.15em] mb-1">Total Volume (24h)</span>
            <span className="text-2xl font-light text-white">{totalVolume}</span>
          </div>
          <div className="flex flex-col items-end pointer-events-none">
            <span className="text-xs text-neutral-500 uppercase tracking-[0.15em] mb-1">Active Flow</span>
            <span className="text-2xl font-light text-white">{activeFlow}</span>
          </div>
        </div>
      </header>

      {/* Main Canvas */}
      <div
        className="flex-1 w-full relative cursor-crosshair"
      >
        <Canvas orthographic camera={{ position: [0, 0, 1], zoom: 1 }}>
          <Suspense fallback={null}>
            <FluidPlane isHovered={true} chartData={chartData} />
          </Suspense>
        </Canvas>

        {/* Axis Labels Overlay */}
        <div className="absolute inset-0 pointer-events-none z-10">
          {/* Data Labels Overlay */}
          <div className="absolute inset-0 pointer-events-none flex justify-center items-center">
            {/* 
              The shader logic:
              Camera is orthographic. Plane is [2,2]. It fills the screen.
              In the fragment shader:
              float aspect = uResolution.x / uResolution.y;
              p.x *= aspect; 
              float chartWidth = 1.4;
              
              This means the chart is exactly 1.4 units *tall* (relative to the 2.0 height),
              but because of p.x *= aspect, it's 1.4 units wide ONLY AFTER dividing by aspect.
              So as a fraction of the screen width (which is 2.0 * aspect wide mathematically in p.x space),
              the chart width is 1.4 / (2.0 * aspect).
              
              In other words, width = (1.4 / 2.0) / aspect = 70% of viewport HEIGHT.
              So 70vh is exactly the width of the chart! 
              And the height of the shader Y calculation is exactly 100vh (2.0 out of 2.0).
            */}
            <div className="relative" style={{ width: '70vh', height: '100vh' }}>
              {chartData.map((normalizedHeight, i) => {
                // Determine horizontal position
                const xPercent = (i / 9) * 100;

                // The baseline starts at shader Y = -0.4 
                const shaderTopY = -0.4 + normalizedHeight;

                // Convert shader Y back to Web CSS Top % (where Top is 0 at Y=1, 100 at Y=-1)
                const yPercent = (1.0 - shaderTopY) * 50;

                const minVal = parseFloat(flowLabels.min) * 1000 || 0;
                const maxVal = parseFloat(flowLabels.max) * 1000 || 1;
                const range = maxVal - minVal;
                const actualValue = ((normalizedHeight - 0.1) / 0.8) * range + minVal;

                if (isNaN(actualValue) || timeLabels.start === '') return null;

                return (
                  <div
                    key={i}
                    className="absolute flex flex-col items-center -translate-x-1/2 -translate-y-full pb-3"
                    style={{ left: `${xPercent}%`, top: `${yPercent}%` }}
                  >
                    <span className="text-[10px] text-white/50 font-mono tracking-wider drop-shadow-md">
                      {Math.round(actualValue).toLocaleString()}
                    </span>
                    <div className="w-1 h-1 rounded-full bg-cyan-400 mt-1 shadow-[0_0_8px_rgba(34,211,238,0.8)]"></div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Y-Axis */}
          <div className="absolute left-8 top-1/2 -translate-y-1/2 flex flex-col items-center justify-between h-[50vh]">
            <span className="text-xs text-neutral-500 font-mono">{flowLabels.max}</span>
            <div className="flex-1 flex items-center justify-center">
              <span className="text-xs text-neutral-400 uppercase tracking-[0.2em] -rotate-90 whitespace-nowrap">Flow Rate (cfs)</span>
            </div>
            <span className="text-xs text-neutral-500 font-mono">{flowLabels.min}</span>
          </div>

          {/* X-Axis */}
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center justify-between w-[60vw] max-w-2xl">
            <span className="text-xs text-neutral-500 font-mono">{timeLabels.start}</span>
            <span className="text-xs text-neutral-400 uppercase tracking-[0.2em]">Time (Last 24h)</span>
            <span className="text-xs text-neutral-500 font-mono">{timeLabels.end}</span>
          </div>

          {/* Footer info */}
          <div className="absolute bottom-8 left-8">
            <span className="text-[10px] text-neutral-600 uppercase tracking-widest">Data: USGS Water Services</span>
          </div>
          <div className="absolute bottom-8 right-8">
            <span className="text-[10px] text-neutral-600 uppercase tracking-widest">Concept by Shahnab</span>
          </div>
        </div>
      </div>
    </div>
  );
}
