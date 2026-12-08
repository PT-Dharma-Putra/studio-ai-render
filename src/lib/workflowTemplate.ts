export function buildComfyWorkflow(params: {
  imageName: string;
  maskName?: string;
  prompt: string;
  controlStrength: number;
  isInpaint: boolean;
}) {
  const { imageName, maskName, prompt, controlStrength, isInpaint } = params;

  return {
    "1": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: "juggernautXL.safetensors" },
    },
    "2": {
      class_type: "ControlNetLoader",
      inputs: { control_net_name: "controlnet-canny-sdxl.safetensors" },
    },
    "3": {
      class_type: "LoadImage",
      inputs: { image: imageName },
    },
    "4": {
      class_type: "CannyEdgePreprocessor",
      inputs: { low_threshold: 100, high_threshold: 200, resolution: 1024, image: ["3", 0] },
    },
    "5": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: `${prompt}, photorealistic architectural interior photography, natural materials, realistic shadows, 8k uhd, sharp focus, magazine quality`,
        clip: ["1", 1],
      },
    },
    "6": {
      class_type: "CLIPTextEncode",
      inputs: {
        text: "cartoon, sketch, 3d wireframe, lowres, blurry, distorted proportions, watermark, text, ugly, deformed",
        clip: ["1", 1],
      },
    },
    "7": {
      class_type: "ControlNetApplyAdvanced",
      inputs: {
        positive: ["5", 0],
        negative: ["6", 0],
        control_net: ["2", 0],
        image: ["4", 0],
        strength: isInpaint ? 0.45 : controlStrength,
        start_percent: 0.0,
        end_percent: 0.9,
      },
    },
    "8": {
      class_type: isInpaint ? "LoadImage" : "VAEEncode",
      inputs: isInpaint
        ? { image: maskName || imageName }
        : { pixels: ["3", 0], vae: ["1", 2] },
    },
    "9": {
      class_type: isInpaint ? "VAEEncodeForInpaint" : "VAEEncode",
      inputs: isInpaint
        ? { pixels: ["3", 0], vae: ["1", 2], mask: ["8", 1], grow_mask_by: 12 }
        : { pixels: ["3", 0], vae: ["1", 2] },
    },
    "10": {
      class_type: "KSampler",
      inputs: {
        seed: Math.floor(Math.random() * 1000000000),
        steps: 25,
        cfg: 6.5,
        sampler_name: "dpmpp_2m_sde",
        scheduler: "karras",
        denoise: isInpaint ? 0.85 : 0.78,
        model: ["1", 0],
        positive: ["7", 0],
        negative: ["7", 1],
        latent_image: ["9", 0],
      },
    },
    "11": {
      class_type: "VAEDecode",
      inputs: { samples: ["10", 0], vae: ["1", 2] },
    },
    "12": {
      class_type: "SaveImage",
      inputs: { filename_prefix: "StudioRender", images: ["11", 0] },
    },
  };
}